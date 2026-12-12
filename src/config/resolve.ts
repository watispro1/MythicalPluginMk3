import type { Issue } from "../errors";
import { isUnsafeKey, type ConfigOf, type ConfigSchema } from "./schema";

export interface ResolvedConfig<S extends ConfigSchema> {
  readonly values: ConfigOf<S>;
  /** Stored values that were ignored: unknown keys, or values that fail the schema (their default is used). */
  readonly issues: readonly Issue[];
}

/**
 * Stored values merged over the schema's defaults. A bad stored value never
 * reaches a plugin: it falls back to the default and is reported in `issues`.
 */
export function resolveConfig<S extends ConfigSchema>(schema: S, stored: Readonly<Record<string, unknown>> | null): ResolvedConfig<S> {
  const values: Record<string, unknown> = {};
  const issues: Issue[] = [];
  for (const [key, f] of Object.entries(schema)) {
    if (stored && Object.prototype.hasOwnProperty.call(stored, key)) {
      const parsed = f.parse(stored[key]);
      if (parsed.ok) {
        values[key] = parsed.value;
        continue;
      }
      issues.push({ path: key, message: `${parsed.error}; using the default` });
    }
    values[key] = f.default;
  }
  for (const key of Object.keys(stored ?? {})) {
    if (!Object.prototype.hasOwnProperty.call(schema, key)) issues.push({ path: key, message: "unknown setting; ignored" });
  }
  return { values: Object.freeze(values) as ConfigOf<S>, issues };
}

/**
 * Checks a partial update against the schema. Unknown keys, unsafe keys and
 * invalid values are all reported; the caller saves nothing when any are found.
 */
export function checkPatch<S extends ConfigSchema>(schema: S, patch: Readonly<Record<string, unknown>>): { values: Partial<ConfigOf<S>>; issues: Issue[] } {
  const values: Record<string, unknown> = {};
  const issues: Issue[] = [];
  if (typeof patch !== "object" || patch === null || Array.isArray(patch)) {
    return { values: values as Partial<ConfigOf<S>>, issues: [{ path: "(config)", message: "a config update must be an object of settings" }] };
  }
  for (const [key, value] of Object.entries(patch)) {
    if (isUnsafeKey(key)) {
      issues.push({ path: key, message: "key is not allowed" });
      continue;
    }
    const f = Object.prototype.hasOwnProperty.call(schema, key) ? schema[key] : undefined;
    if (!f) {
      issues.push({ path: key, message: "unknown setting" });
      continue;
    }
    const parsed = f.parse(value);
    if (parsed.ok) values[key] = parsed.value;
    else issues.push({ path: key, message: parsed.error });
  }
  return { values: values as Partial<ConfigOf<S>>, issues };
}
