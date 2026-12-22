"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JSON_SCHEMA_DIALECT = void 0;
exports.configJsonSchema = configJsonSchema;
/** The JSON Schema dialect that `configJsonSchema` writes. */
exports.JSON_SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";
/** A copy of `value` made only of finite numbers, strings, booleans, null, arrays and plain objects; null when it has anything else. */
function jsonSafe(value, seen = new Set()) {
    if (value === null)
        return { ok: true, value: null };
    if (typeof value === "string" || typeof value === "boolean")
        return { ok: true, value };
    if (typeof value === "number")
        return Number.isFinite(value) ? { ok: true, value } : { ok: false };
    if (typeof value !== "object")
        return { ok: false };
    if (seen.has(value))
        return { ok: false };
    seen.add(value);
    try {
        if (Array.isArray(value)) {
            const out = [];
            for (const item of value) {
                const safe = jsonSafe(item, seen);
                if (!safe.ok)
                    return { ok: false };
                out.push(safe.value);
            }
            return { ok: true, value: out };
        }
        const proto = Object.getPrototypeOf(value);
        if (proto !== Object.prototype && proto !== null)
            return { ok: false };
        const out = {};
        for (const [key, item] of Object.entries(value)) {
            const safe = jsonSafe(item, seen);
            if (!safe.ok)
                return { ok: false };
            out[key] = safe.value;
        }
        return { ok: true, value: out };
    }
    finally {
        seen.delete(value);
    }
}
/** A JSON-safe copy of a default value, or nothing when it can't be written as JSON (functions, NaN, Infinity, cycles, class instances). */
function defaultOf(value) {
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
function configJsonSchema(schema, options = {}) {
    const properties = {};
    for (const [key, field] of Object.entries(schema)) {
        properties[key] = { ...field.json, ...defaultOf(field.default) };
    }
    return {
        $schema: exports.JSON_SCHEMA_DIALECT,
        ...(options.title !== undefined ? { title: options.title } : {}),
        ...(options.description !== undefined ? { description: options.description } : {}),
        type: "object",
        properties,
        additionalProperties: false,
    };
}
