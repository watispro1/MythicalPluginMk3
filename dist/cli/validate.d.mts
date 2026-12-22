import { type Issue } from "../errors.mjs";
import { type AppDefinition } from "../app.mjs";
export interface LoadedPlugins {
    readonly plugins: readonly unknown[];
    readonly app: readonly AppDefinition[];
    readonly reservedCommands: readonly string[];
}
/**
 * Plugins and standalone handlers exported by a module: a config object
 * (`plugins`, optional `app`, `commands`, `reservedCommands`), or plugin and
 * handler exports directly.
 */
export declare function pluginsFromModule(mod: Record<string, unknown>): LoadedPlugins;
export declare function loadModule(file: string, cwd: string): Promise<Record<string, unknown>>;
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
export declare const CONFIG_NAMES: readonly [`${string}.config.ts`, `${string}.config.js`, `${string}.config.mjs`, `${string}.config.cjs`];
export declare function validatePlugins(options: ValidateOptions): Promise<ValidateResult>;
export declare function formatValidateResult(result: ValidateResult): {
    readonly text: string;
    readonly stream: "stdout" | "stderr";
};
