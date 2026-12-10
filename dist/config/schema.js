"use strict";
/**
 * A small typed schema for per-guild plugin config. Each field knows its
 * default and how to check a stored value, so a plugin always sees a complete,
 * valid config object even when the stored document is old, partial or was
 * edited by hand.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.field = void 0;
exports.isUnsafeKey = isUnsafeKey;
exports.defaultsOf = defaultsOf;
const SNOWFLAKE = /^\d{17,20}$/;
/**
 * A copy of `pattern` without the g and y flags. Those make RegExp.test()
 * remember where it stopped, so the same value would pass and fail in turns.
 */
function stateless(pattern) {
    if (!pattern)
        return undefined;
    if (!(pattern instanceof RegExp))
        throw new TypeError("pattern must be a RegExp");
    return pattern.global || pattern.sticky ? new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, "")) : pattern;
}
function checkLimits(kind, min, max) {
    for (const [name, value] of [["min", min], ["max", max]]) {
        if (value !== undefined && (typeof value !== "number" || Number.isNaN(value)))
            throw new TypeError(`${kind} field: ${name} must be a number`);
    }
    if (min !== undefined && max !== undefined && min > max)
        throw new TypeError(`${kind} field: min (${min}) is greater than max (${max})`);
}
function ok(value) {
    return { ok: true, value };
}
function fail(error) {
    return { ok: false, error };
}
function make(kind, def, parse) {
    const field = { kind, default: def, parse };
    const checked = parse(def);
    if (!checked.ok)
        throw new TypeError(`Default for ${kind} field is invalid: ${checked.error}`);
    return Object.freeze(field);
}
function boolean(def) {
    return make("boolean", def, (v) => (typeof v === "boolean" ? ok(v) : fail("expected true or false")));
}
function number(def, rules = {}) {
    checkLimits("number", rules.min, rules.max);
    return make("number", def, (v) => {
        if (typeof v !== "number" || !Number.isFinite(v))
            return fail("expected a number");
        if (rules.integer && !Number.isInteger(v))
            return fail("expected a whole number");
        if (rules.min !== undefined && v < rules.min)
            return fail(`must be at least ${rules.min}`);
        if (rules.max !== undefined && v > rules.max)
            return fail(`must be at most ${rules.max}`);
        return ok(v);
    });
}
function string(def, rules = {}) {
    checkLimits("string", rules.minLength, rules.maxLength);
    const pattern = stateless(rules.pattern);
    return make("string", def, (v) => {
        if (typeof v !== "string")
            return fail("expected text");
        if (rules.minLength !== undefined && v.length < rules.minLength)
            return fail(`must be at least ${rules.minLength} characters`);
        if (rules.maxLength !== undefined && v.length > rules.maxLength)
            return fail(`must be at most ${rules.maxLength} characters`);
        if (pattern && !pattern.test(v))
            return fail("has the wrong format");
        return ok(v);
    });
}
function choice(choices, def) {
    return make("choice", def, (v) => typeof v === "string" && choices.includes(v) ? ok(v) : fail(`must be one of: ${choices.join(", ")}`));
}
/** A Discord ID (channel, role, user), or null when unset. */
function snowflake(def = null) {
    return make("snowflake", def, (v) => {
        if (v === null)
            return ok(null);
        return typeof v === "string" && SNOWFLAKE.test(v) ? ok(v) : fail("expected a Discord ID or null");
    });
}
function list(item, def = [], rules = {}) {
    return make("list", def, (v) => {
        if (!Array.isArray(v))
            return fail("expected a list");
        if (rules.max !== undefined && v.length > rules.max)
            return fail(`may hold at most ${rules.max} entries`);
        const out = [];
        for (const [index, entry] of v.entries()) {
            const parsed = item.parse(entry);
            if (!parsed.ok)
                return fail(`entry ${index + 1} ${parsed.error}`);
            out.push(parsed.value);
        }
        return ok(Object.freeze(out));
    });
}
/** `inner`, or null when unset: an optional channel name, an optional limit. Defaults to null. */
function nullable(inner, def = null) {
    return make(`nullable ${inner.kind}`, def, (v) => (v === null ? ok(null) : inner.parse(v)));
}
/** True for keys that would be unsafe as Mongo field names. */
function isUnsafeKey(key) {
    return key.length === 0 || key.startsWith("$") || key.includes(".") || key === "__proto__" || key === "constructor" || key === "prototype";
}
function record(value, def = {}, rules = {}) {
    const keyPattern = stateless(rules.keyPattern);
    return make("record", def, (v) => {
        if (typeof v !== "object" || v === null || Array.isArray(v))
            return fail("expected an object");
        const entries = Object.entries(v);
        if (rules.maxEntries !== undefined && entries.length > rules.maxEntries)
            return fail(`may hold at most ${rules.maxEntries} entries`);
        const out = Object.create(null);
        for (const [key, entry] of entries) {
            if (isUnsafeKey(key))
                return fail(`key "${key}" is not allowed`);
            if (keyPattern && !keyPattern.test(key))
                return fail(`key "${key}" has the wrong format`);
            const parsed = value.parse(entry);
            if (!parsed.ok)
                return fail(`"${key}" ${parsed.error}`);
            out[key] = parsed.value;
        }
        return ok(Object.freeze(out));
    });
}
/** Field builders: `field.boolean(false)`, `field.number(5, { min: 1, max: 10, integer: true })`, ... */
exports.field = { boolean, number, string, choice, snowflake, list, record, nullable };
/** The default config for a schema. */
function defaultsOf(schema) {
    const out = {};
    for (const [key, f] of Object.entries(schema))
        out[key] = f.default;
    return Object.freeze(out);
}
