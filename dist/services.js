"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.defineServiceKey = defineServiceKey;
exports.isServiceKey = isServiceKey;
exports.servicePluginName = servicePluginName;
/**
 * Typed handles for inter-plugin services. A plugin exports a ServiceKey<T>
 * alongside its definition, provides the implementation in `provides(ctx)`,
 * and dependents call `ctx.service(key)` or `ctx.requireService(key)` without
 * manual casts.
 */
const meta_1 = require("./meta");
const SERVICE_KEY = Symbol.for(`${meta_1.FRAMEWORK_NAME}/service-key`);
function defineServiceKey(plugin) {
    if (typeof plugin !== "string" || !plugin)
        throw new TypeError("defineServiceKey needs a plugin name");
    return Object.freeze({ [SERVICE_KEY]: true, plugin });
}
function isServiceKey(value) {
    return typeof value === "object" && value !== null && value[SERVICE_KEY] === true;
}
function servicePluginName(key) {
    if (typeof key === "string")
        return key;
    if (isServiceKey(key))
        return key.plugin;
    throw new TypeError("service key must be a plugin name or a key from defineServiceKey()");
}
