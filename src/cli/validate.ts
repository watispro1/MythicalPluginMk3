/** `mythical validate`: load plugin modules and check every definition without a client. */
import { existsSync } from "node:fs";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { formatIssues, type Issue } from "../errors";
import { isPlugin } from "../types";
import { validatePlugin, validateRegistry } from "../validate";
import type { Plugin } from "../types";

export interface LoadedPlugins {
  readonly plugins: readonly unknown[];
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

/** Plugins exported by a module, either as a config object (`plugins: [...]`) or as plugin exports. */
export function pluginsFromModule(mod: Record<string, unknown>): LoadedPlugins {
  const configLike = [mod["plugins"], isRecord(mod["default"]) ? mod["default"]["plugins"] : undefined].find((value) => Array.isArray(value));
  if (configLike !== undefined) {
    if (!Array.isArray(configLike)) throw new Error("plugins must be an array");
    const reservedRaw = mod["reservedCommands"] ?? (isRecord(mod["default"]) ? mod["default"]["reservedCommands"] : undefined);
    if (reservedRaw !== undefined && (!Array.isArray(reservedRaw) || reservedRaw.some((v) => typeof v !== "string"))) {
      throw new Error("reservedCommands must be an array of command names");
    }
    return { plugins: configLike as readonly unknown[], reservedCommands: (reservedRaw as readonly string[] | undefined) ?? [] };
  }
  const plugins: unknown[] = [];
  const add = (value: unknown): void => {
    if (isPlugin(value)) plugins.push(value);
    else if (isPluginList(value)) plugins.push(...value);
  };
  add(mod["default"]);
  for (const [key, value] of Object.entries(mod)) {
    if (key !== "default") add(value);
  }
  if (!plugins.length) throw new Error("no plugins exported (export plugins, a default plugin, or a config object with a plugins array)");
  return { plugins, reservedCommands: [] };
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

export async function validatePlugins(options: ValidateOptions): Promise<ValidateResult> {
  const paths = options.paths.length ? [...options.paths] : CONFIG_NAMES.filter((name) => existsSync(resolve(options.cwd, name))).slice(0, 1);
  if (!paths.length) {
    return { ok: false, plugins: [], issues: [], loadErrors: [`no plugin files given and no mythical.config.ts/.js/.mjs/.cjs found in ${options.cwd}`] };
  }
  const plugins: unknown[] = [];
  const reserved: string[] = [];
  const loadErrors: string[] = [];
  for (const file of paths) {
    try {
      const loaded = pluginsFromModule(await loadModule(file, options.cwd));
      plugins.push(...loaded.plugins);
      reserved.push(...loaded.reservedCommands);
    } catch (error) {
      loadErrors.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (loadErrors.length) return { ok: false, plugins: [], issues: [], loadErrors };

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
