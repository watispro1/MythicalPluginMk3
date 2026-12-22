/**
 * JSON Schema export for config schemas. Tools, editors and admin panels can
 * read the field names, types, limits, choices and defaults without importing
 * the framework's TypeScript types.
 */
import type { ConfigSchema, JsonSchema } from "./schema";

/** The JSON Schema dialect that `configJsonSchema` writes. */
export const JSON_SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";

export interface ConfigJsonSchemaOptions {
  readonly title?: string;
  readonly description?: string;
}

export interface ConfigJsonSchema {
  readonly $schema: string;
  readonly title?: string;
  readonly description?: string;
  readonly type: "object";
  readonly properties: Readonly<Record<string, JsonSchema>>;
  readonly additionalProperties: false;
}

/** A copy of `value` made only of finite numbers, strings, booleans, null, arrays and plain objects; null when it has anything else. */
function jsonSafe(value: unknown, seen = new Set<unknown>()): { ok: true; value: unknown } | { ok: false } {
  if (value === null) return { ok: true, value: null };
  if (typeof value === "string" || typeof value === "boolean") return { ok: true, value };
  if (typeof value === "number") return Number.isFinite(value) ? { ok: true, value } : { ok: false };
  if (typeof value !== "object") return { ok: false };
  if (seen.has(value)) return { ok: false };
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const out: unknown[] = [];
      for (const item of value) {
        const safe = jsonSafe(item, seen);
        if (!safe.ok) return { ok: false };
        out.push(safe.value);
      }
      return { ok: true, value: out };
    }
    const proto = Object.getPrototypeOf(value) as unknown;
    if (proto !== Object.prototype && proto !== null) return { ok: false };
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const safe = jsonSafe(item, seen);
      if (!safe.ok) return { ok: false };
      out[key] = safe.value;
    }
    return { ok: true, value: out };
  } finally {
    seen.delete(value);
  }
}

/** A JSON-safe copy of a default value, or nothing when it can't be written as JSON (functions, NaN, Infinity, cycles, class instances). */
function defaultOf(value: unknown): JsonSchema {
  const safe = jsonSafe(value);
  return safe.ok ? { default: safe.value } : {};
}

/**
 * A JSON Schema (draft 2020-12) object for a config schema. Every property is
 * optional because `resolveConfig` fills defaults; `additionalProperties` is
 * false because unknown stored keys are ignored. Regex flags other than none
 * are not part of JSON Schema, so only the pattern source is written. String
 * `minLength`/`maxLength` count UTF-16 code units at runtime but code points
 * in JSON Schema, so an emoji counts as two at runtime and one in the schema.
 */
export function configJsonSchema(schema: ConfigSchema, options: ConfigJsonSchemaOptions = {}): ConfigJsonSchema {
  const properties: Record<string, JsonSchema> = {};
  for (const [key, field] of Object.entries(schema)) {
    properties[key] = { ...field.json, ...defaultOf(field.default) };
  }
  return {
    $schema: JSON_SCHEMA_DIALECT,
    ...(options.title !== undefined ? { title: options.title } : {}),
    ...(options.description !== undefined ? { description: options.description } : {}),
    type: "object",
    properties,
    additionalProperties: false,
  };
}
