/** CLI `diff` and `deploy`: inspect and sync Discord application commands from the CLI. */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { REST, Routes, type RESTPostAPIApplicationCommandsJSONBody } from "discord.js";
import { buildAppPlugin, type AppDefinition } from "../app";
import { FRAMEWORK_NAME } from "../meta";
import { PluginRegistry } from "../registry";
import {
  buildCommand,
  buildContextMenu,
  diffCommands,
  registerCommands,
  type CommandDiff,
  type ReadableCommandRest,
  type RegistrationTarget,
} from "../registration";
import { loadModule, pluginsFromModule } from "./validate";

const DEFAULT_CONFIG_FILES = ["ts", "mjs", "js", "cjs"].map((ext) => `${FRAMEWORK_NAME}.config.${ext}`);

export interface DiffDeployBaseOptions {
  readonly cwd: string;
  readonly paths?: readonly string[];
  readonly applicationId: string;
  readonly target: RegistrationTarget;
  readonly token?: string;
  readonly rest?: ReadableCommandRest;
}

export interface DeployOptions extends DiffDeployBaseOptions {
  readonly dryRun?: boolean;
  readonly force?: boolean;
}

export interface DiffResult {
  readonly ok: boolean;
  readonly diff: CommandDiff | null;
  readonly count: number;
  readonly error?: string;
}

export interface DeployResult {
  readonly ok: boolean;
  readonly registered: boolean;
  readonly dryRun: boolean;
  readonly count: number;
  readonly diff: CommandDiff | null;
  readonly error?: string;
}

function routeFor(applicationId: string, target: RegistrationTarget): `/${string}` {
  return target.scope === "global"
    ? Routes.applicationCommands(applicationId)
    : Routes.applicationGuildCommands(applicationId, target.guildId);
}

async function loadLocalPayloads(cwd: string, paths: readonly string[] | undefined): Promise<RESTPostAPIApplicationCommandsJSONBody[]> {
  let files = [...(paths ?? [])];
  if (!files.length) {
    const found = DEFAULT_CONFIG_FILES.find((f) => existsSync(resolve(cwd, f)));
    if (!found) {
      throw new Error(`no files given and none of ${DEFAULT_CONFIG_FILES.join(", ")} found`);
    }
    files = [found];
  }
  const plugins: unknown[] = [];
  const apps: AppDefinition[] = [];
  const reserved: string[] = [];
  for (const file of files) {
    const mod = await loadModule(file, cwd);
    const loaded = pluginsFromModule(mod);
    plugins.push(...loaded.plugins);
    apps.push(...loaded.app);
    reserved.push(...loaded.reservedCommands);
  }
  const merged = [...plugins];
  if (apps.length) {
    const combined: AppDefinition = {
      name: apps.find((a) => a.name)?.name,
      commands: apps.flatMap((a) => a.commands ?? []),
      contextMenus: apps.flatMap((a) => a.contextMenus ?? []),
      components: apps.flatMap((a) => a.components ?? []),
    };
    const appPlugin = buildAppPlugin(combined, merged);
    if (appPlugin) merged.push(appPlugin);
  }
  const registry = new PluginRegistry(merged, { reservedCommands: reserved });
  return [
    ...registry.allCommands().map((e) => buildCommand(e.command).toJSON()),
    ...registry.allContextMenus().map((e) => buildContextMenu(e.contextMenu).toJSON()),
  ];
}

function resolveRest(options: DiffDeployBaseOptions): ReadableCommandRest {
  if (options.rest) return options.rest;
  if (!options.token) throw new Error("missing Discord bot token (set DISCORD_TOKEN or pass --token)");
  return new REST().setToken(options.token);
}

export async function diffRemoteCommands(options: DiffDeployBaseOptions): Promise<DiffResult> {
  try {
    const local = await loadLocalPayloads(options.cwd, options.paths);
    const rest = resolveRest(options);
    const raw = await rest.get(routeFor(options.applicationId, options.target));
    const remote = Array.isArray(raw) ? raw : [];
    const diff = diffCommands(remote, local);
    return { ok: true, diff, count: local.length };
  } catch (error) {
    return { ok: false, diff: null, count: 0, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function deployCommands(options: DeployOptions): Promise<DeployResult> {
  try {
    const local = await loadLocalPayloads(options.cwd, options.paths);
    const rest = resolveRest(options);
    const raw = await rest.get(routeFor(options.applicationId, options.target));
    const remote = Array.isArray(raw) ? raw : [];
    const diff = diffCommands(remote, local);
    const unchanged = diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0;
    if (options.dryRun || (unchanged && !options.force)) {
      return { ok: true, registered: false, dryRun: Boolean(options.dryRun), count: local.length, diff };
    }
    const count = await registerCommands(rest, options.applicationId, local, options.target);
    return { ok: true, registered: true, dryRun: false, count, diff };
  } catch (error) {
    return {
      ok: false,
      registered: false,
      dryRun: Boolean(options.dryRun),
      count: 0,
      diff: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function formatDiffResult(result: DiffResult, scopeLabel: string): { readonly text: string; readonly stream: "stdout" | "stderr" } {
  if (!result.ok || !result.diff) return { text: `Error: ${result.error ?? "unknown error"}\n`, stream: "stderr" };
  const { added, changed, removed, unchanged } = result.diff;
  if (!added.length && !changed.length && !removed.length) {
    return { text: `In sync (${scopeLabel}): ${unchanged.length} command${unchanged.length === 1 ? "" : "s"} unchanged.\n`, stream: "stdout" };
  }
  const lines = [`Diff (${scopeLabel}):`];
  for (const name of added) lines.push(`  + ${name}`);
  for (const name of changed) lines.push(`  ~ ${name}`);
  for (const name of removed) lines.push(`  - ${name}`);
  lines.push(`Summary: ${added.length} added, ${changed.length} changed, ${removed.length} removed, ${unchanged.length} unchanged.`);
  return { text: `${lines.join("\n")}\n`, stream: "stdout" };
}

export function formatDeployResult(result: DeployResult, scopeLabel: string): { readonly text: string; readonly stream: "stdout" | "stderr" } {
  if (!result.ok) return { text: `Error: ${result.error ?? "unknown error"}\n`, stream: "stderr" };
  if (result.dryRun) {
    const base = formatDiffResult({ ok: true, diff: result.diff, count: result.count }, scopeLabel).text;
    return { text: `${base}Dry run: no changes sent to Discord.\n`, stream: "stdout" };
  }
  if (!result.registered) {
    return { text: `Up to date (${scopeLabel}): ${result.count} command${result.count === 1 ? "" : "s"}, skipped registration.\n`, stream: "stdout" };
  }
  return { text: `Deployed ${result.count} command${result.count === 1 ? "" : "s"} (${scopeLabel}).\n`, stream: "stdout" };
}
