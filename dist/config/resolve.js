"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveConfig = resolveConfig;
exports.checkPatch = checkPatch;
const schema_1 = require("./schema");
/**
 * Stored values merged over the schema's defaults. A bad stored value never
 * reaches a plugin: it falls back to the default and is reported in `issues`.
 */
function resolveConfig(schema, stored) {
    const values = {};
    const issues = [];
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
        if (!Object.prototype.hasOwnProperty.call(schema, key))
            issues.push({ path: key, message: "unknown setting; ignored" });
    }
    return { values: Object.freeze(values), issues };
}
/**
 * Checks a partial update against the schema. Unknown keys, unsafe keys and
 * invalid values are all reported; the caller saves nothing when any are found.
 */
function checkPatch(schema, patch) {
    const values = {};
    const issues = [];
    if (typeof patch !== "object" || patch === null || Array.isArray(patch)) {
        return { values: values, issues: [{ path: "(config)", message: "a config update must be an object of settings" }] };
    }
    for (const [key, value] of Object.entries(patch)) {
        if ((0, schema_1.isUnsafeKey)(key)) {
            issues.push({ path: key, message: "key is not allowed" });
            continue;
        }
        const f = Object.prototype.hasOwnProperty.call(schema, key) ? schema[key] : undefined;
        if (!f) {
            issues.push({ path: key, message: "unknown setting" });
            continue;
        }
        const parsed = f.parse(value);
        if (parsed.ok)
            values[key] = parsed.value;
        else
            issues.push({ path: key, message: parsed.error });
    }
    return { values: values, issues };
}
