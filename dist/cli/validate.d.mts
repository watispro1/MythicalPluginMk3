import { type Issue } from "../errors.mjs";
export interface LoadedPlugins {
    readonly plugins: readonly unknown[];
    readonly reservedCommands: readonly string[];
}
/** Plugins exported by a module, either as a config object (`plugins: [...]`) or as plugin exports. */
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
export declare const CONFIG_NAMES: readonly ["mythical.config.ts", "mythical.config.js", "mythical.config.mjs", "mythical.config.cjs"];
export declare function validatePlugins(options: ValidateOptions): Promise<ValidateResult>;
export declare function formatValidateResult(result: ValidateResult): {
    readonly text: string;
    readonly stream: "stdout" | "stderr";
};
