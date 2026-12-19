"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PluginEventBus = void 0;
exports.defineEventKey = defineEventKey;
exports.isEventKey = isEventKey;
exports.eventKeyName = eventKeyName;
/**
 * Typed pub/sub event bus for decoupled plugin-to-plugin communication.
 * Plugins define keys with `defineEventKey<Payload>("economy:balance-changed")`,
 * emit with `ctx.emitEvent(key, payload)`, and subscribe with
 * `ctx.onEvent(key, handler)`. Subscriptions registered through a plugin's
 * lifecycle context are removed automatically when the plugin unloads or is
 * disabled, and handler errors are isolated.
 */
const meta_1 = require("./meta");
const EVENT_KEY = Symbol.for(`${meta_1.FRAMEWORK_NAME}/event-key`);
function defineEventKey(name) {
    if (typeof name !== "string" || !name.trim())
        throw new TypeError("defineEventKey needs a non-empty event name");
    return Object.freeze({ [EVENT_KEY]: true, name });
}
function isEventKey(value) {
    return typeof value === "object" && value !== null && value[EVENT_KEY] === true;
}
function eventKeyName(key) {
    if (typeof key === "string" && key.trim())
        return key;
    if (isEventKey(key))
        return key.name;
    throw new TypeError("event key must be a non-empty string or a key from defineEventKey()");
}
class PluginEventBus {
    subs = new Map();
    on(event, handler, options = {}) {
        const sub = { plugin: options.plugin ?? null, event, handler, onError: options.onError };
        let bucket = this.subs.get(event);
        if (!bucket)
            this.subs.set(event, (bucket = new Set()));
        bucket.add(sub);
        return () => {
            bucket.delete(sub);
            if (bucket.size === 0)
                this.subs.delete(event);
        };
    }
    async emit(event, payload, isActive) {
        const bucket = this.subs.get(event);
        if (!bucket || bucket.size === 0)
            return 0;
        const list = [...bucket];
        let delivered = 0;
        for (const sub of list) {
            if (sub.plugin !== null && !isActive(sub.plugin))
                continue;
            delivered += 1;
            try {
                await sub.handler(payload);
            }
            catch (error) {
                sub.onError?.(error);
            }
        }
        return delivered;
    }
    removePlugin(plugin) {
        for (const [event, bucket] of this.subs) {
            for (const sub of bucket) {
                if (sub.plugin === plugin)
                    bucket.delete(sub);
            }
            if (bucket.size === 0)
                this.subs.delete(event);
        }
    }
}
exports.PluginEventBus = PluginEventBus;
