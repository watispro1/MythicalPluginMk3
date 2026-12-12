import type { Issue } from "../errors.mjs";
import { type ConfigOf, type ConfigSchema } from "./schema.mjs";
export interface ResolvedConfig<S extends ConfigSchema> {
    readonly values: ConfigOf<S>;
    /** Stored values that were ignored: unknown keys, or values that fail the schema (their default is used). */
    readonly issues: readonly Issue[];
}
/**
 * Stored values merged over the schema's defaults. A bad stored value never
 * reaches a plugin: it falls back to the default and is reported in `issues`.
 */
export declare function resolveConfig<S extends ConfigSchema>(schema: S, stored: Readonly<Record<string, unknown>> | null): ResolvedConfig<S>;
/**
 * Checks a partial update against the schema. Unknown keys, unsafe keys and
 * invalid values are all reported; the caller saves nothing when any are found.
 */
export declare function checkPatch<S extends ConfigSchema>(schema: S, patch: Readonly<Record<string, unknown>>): {
    values: Partial<ConfigOf<S>>;
    issues: Issue[];
};
