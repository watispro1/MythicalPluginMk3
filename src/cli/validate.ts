/** `mythical validate`: load plugin, app and handler modules and check every definition without a client. */
import { existsSync } from "node:fs";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { formatIssues, type Issue } from "../errors";
import { appToPlugin, isAppDefinition, type AppDefinition } from "../app";
import type { ConfigSchema } from "../config/schema";
import {
  isCommandDefinition,
  isComponentDefinition,
  isContextMenuDefinition,
  isEventsDefinition,
  isMessageCommandDefinition,
  isPlugin,
  type Plugin,
  type PluginEvents,
} from "../types";
import { validatePlugin, validateRegistry } from "../validate";

export interface LoadedPlugins {
  readonly plugins: readonly unknown[];
  readonly app: readonly AppDefinition[];
  readonly reservedCommands: readonly string[];
}

// Keep a native dynamic import in the CommonJS build so .mjs and .ts modules
// load the way Node loads them (tsc would turn import() into require()).
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const importModule = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<Record<string, unknown>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isPluginList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value) && value.every((entry) => isPlugin(entry));
}

/** An app definition, or a plain object with app keys, from a config module's `app` export. */
function asApp(value: unknown): AppDefinition | null {
  if (!isRecord(value) || Array.isArray(value)) return null;
  const keys = ["commands", "messageCommands", "contextMenus", "components", "events", "config", "name"];
  return keys.some((k) => k in value) ? value : null;
}

function asArray(value: unknown, key: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${key} must be an array`);
  return value;
}

/** App pieces from a config module: `export const commands = [...]`, `components`, `contextMenus`, `events`. */
function collectAppExports(source: Record<string, unknown>, apps: AppDefinition[]): void {
  const app = asApp(source["app"]);
  if (app) apps.push(app);
  if (source["commands"] !== undefined) apps.push({ commands: asArray(source["commands"], "commands") as AppDefinition["commands"] });
  if (source["messageCommands"] !== undefined) apps.push({ messageCommands: asArray(source["messageCommands"], "messageCommands") as AppDefinition["messageCommands"] });
  if (source["contextMenus"] !== undefined) apps.push({ contextMenus: asArray(source["contextMenus"], "contextMenus") as AppDefinition["contextMenus"] });
  if (source["components"] !== undefined) apps.push({ components: asArray(source["components"], "components") as AppDefinition["components"] });
  const events = source["events"];
  if (events !== undefined) {
    if (!isRecord(events) || Array.isArray(events)) throw new Error("events must be an object of handlers");
    apps.push({ events });
  }
}

/**
 * Plugins and standalone handlers exported by a module: a config object
 * (`plugins`, optional `app`, `commands`, `reservedCommands`), or plugin and
 * handler exports directly.
 */
export function pluginsFromModule(mod: Record<string, unknown>): LoadedPlugins {
  const apps: AppDefinition[] = [];
  const defaultObj = isRecord(mod["default"]) ? mod["default"] : null;
  const configLike = [mod["plugins"], defaultObj?.["plugins"]].find((value) => Array.isArray(value));
  if (configLike !== undefined) {
    if (!Array.isArray(configLike)) throw new Error("plugins must be an array");
    const reservedRaw = mod["reservedCommands"] ?? defaultObj?.["reservedCommands"];
    if (reservedRaw !== undefined && (!Array.isArray(reservedRaw) || reservedRaw.some((v) => typeof v !== "string"))) {
      throw new Error("reservedCommands must be an array of command names");
    }
    collectAppExports(mod, apps);
    if (defaultObj) collectAppExports(defaultObj, apps);
    return { plugins: configLike as readonly unknown[], app: apps, reservedCommands: (reservedRaw as readonly string[] | undefined) ?? [] };
  }

  const plugins: unknown[] = [];
  const consider = (value: unknown): void => {
    if (isPlugin(value)) plugins.push(value);
    else if (isPluginList(value)) plugins.push(...value);
    else if (isCommandDefinition(value)) apps.push({ commands: [value] });
    else if (isMessageCommandDefinition(value)) apps.push({ messageCommands: [value] });
    else if (isComponentDefinition(value)) apps.push({ components: [value] });
    else if (isContextMenuDefinition(value)) apps.push({ contextMenus: [value] });
    else if (isEventsDefinition(value)) apps.push({ events: value });
    else if (isAppDefinition(value)) apps.push(value);
  };
  consider(mod["default"]);
  for (const [key, value] of Object.entries(mod)) {
    if (key === "default") continue;
    consider(value);
  }
  if (!plugins.length && !apps.length) {
    throw new Error("no plugins or handlers exported (export plugins, a command, a message command, a component, a context menu, an events map, or a config object with a plugins array)");
  }
  return { plugins, app: apps, reservedCommands: [] };
}

const TS_HINT = "This Node version cannot load TypeScript files; use Node 22.18 or newer, or pass a .js, .mjs or .cjs file.";

export async function loadModule(file: string, cwd: string): Promise<Record<string, unknown>> {
  const abs = resolve(cwd, file);
  if (!existsSync(abs)) throw new Error(`file not found: ${file}`);
  try {
    return await importModule(pathToFileURL(abs).href);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = (error as NodeJS.ErrnoException | null)?.code;
    const hint = extname(abs) === ".ts" && code === "ERR_UNKNOWN_FILE_EXTENSION" ? `\n${TS_HINT}` : "";
    throw new Error(`could not load ${file}: ${message}${hint}`, { cause: error });
  }
}

export interface ValidateOptions {
  readonly cwd: string;
  readonly paths: readonly string[];
}

export interface ValidateResult {
  readonly ok: boolean;
  readonly plugins: readonly string[];
  readonly issues: readonly Issue[];
  readonly loadErrors: readonly string[];
}

/** The default config names, in the order they are tried. */
export const CONFIG_NAMES = ["mythical.config.ts", "mythical.config.js", "mythical.config.mjs", "mythical.config.cjs"] as const;

/** Combines app pieces from several files into one app definition. Null when there are none. */
function mergeApps(pieces: readonly AppDefinition[]): AppDefinition | null {
  if (!pieces.length) return null;
  const events: Record<string, unknown> = {};
  for (const piece of pieces) Object.assign(events, piece.events ?? {});
  const merged: {
    name?: string;
    config?: ConfigSchema;
    commands: NonNullable<AppDefinition["commands"]>;
    messageCommands: NonNullable<AppDefinition["messageCommands"]>;
    contextMenus: NonNullable<AppDefinition["contextMenus"]>;
    components: NonNullable<AppDefinition["components"]>;
    events: PluginEvents;
  } = {
    commands: pieces.flatMap((p) => p.commands ?? []),
    messageCommands: pieces.flatMap((p) => p.messageCommands ?? []),
    contextMenus: pieces.flatMap((p) => p.contextMenus ?? []),
    components: pieces.flatMap((p) => p.components ?? []),
    events,
  };
  const name = pieces.find((p) => p.name !== undefined)?.name;
  const config = pieces.find((p) => p.config !== undefined)?.config;
  if (name !== undefined) merged.name = name;
  if (config !== undefined) merged.config = config;
  return merged;
}

export async function validatePlugins(options: ValidateOptions): Promise<ValidateResult> {
  const paths = options.paths.length ? [...options.paths] : CONFIG_NAMES.filter((name) => existsSync(resolve(options.cwd, name))).slice(0, 1);
  if (!paths.length) {
    return { ok: false, plugins: [], issues: [], loadErrors: [`no plugin files given and no mythical.config.ts/.js/.mjs/.cjs found in ${options.cwd}`] };
  }
  const plugins: unknown[] = [];
  const appPieces: AppDefinition[] = [];
  const reserved: string[] = [];
  const loadErrors: string[] = [];
  for (const file of paths) {
    try {
      const loaded = pluginsFromModule(await loadModule(file, options.cwd));
      plugins.push(...loaded.plugins);
      appPieces.push(...loaded.app);
      reserved.push(...loaded.reservedCommands);
    } catch (error) {
      loadErrors.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (loadErrors.length) return { ok: false, plugins: [], issues: [], loadErrors };

  const app = mergeApps(appPieces);
  if (app) plugins.push(appToPlugin(app));
  const issues: Issue[] = [];
  for (const plugin of plugins) issues.push(...validatePlugin(plugin));
  if (!issues.length) issues.push(...validateRegistry(plugins as readonly Plugin[], reserved));
  const names = plugins.map((p) => (isPlugin(p) ? p.name : "(invalid)"));
  return { ok: issues.length === 0, plugins: names, issues, loadErrors: [] };
}

export function formatValidateResult(result: ValidateResult): { readonly text: string; readonly stream: "stdout" | "stderr" } {
  if (result.loadErrors.length) {
    return { text: `${result.loadErrors.map((e) => `Error: ${e}`).join("\n")}\n`, stream: "stderr" };
  }
  if (result.issues.length) {
    const count = result.issues.length;
    return { text: `${count} plugin problem${count === 1 ? "" : "s"}:\n${formatIssues(result.issues)}\n`, stream: "stderr" };
  }
  return { text: `Valid: ${result.plugins.length} plugin${result.plugins.length === 1 ? "" : "s"} (${result.plugins.join(", ")}).\n`, stream: "stdout" };
}
