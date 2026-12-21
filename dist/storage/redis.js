"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RedisConfigStore = void 0;
const adapterCommon_1 = require("./adapterCommon");
const types_1 = require("./types");
const PREFIX = /^\S+$/;
/**
 * Keeps per-guild plugin config in one Redis hash per guild: key
 * `<prefix>:<guildId>`, field `<plugin>`, value JSON. No client is bundled.
 */
class RedisConfigStore {
    client;
    prefix;
    constructor(client, options = {}) {
        this.client = client;
        const prefix = options.prefix ?? "mythical";
        if (typeof prefix !== "string" || !PREFIX.test(prefix)) {
            throw new TypeError(`prefix must be a non-empty string without spaces: ${String(prefix)}`);
        }
        this.prefix = prefix;
    }
    key(guildId) {
        return `${this.prefix}:${guildId}`;
    }
    async load(guildId, plugin) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        const raw = await this.client.hGet(this.key(guildId), plugin);
        return (0, adapterCommon_1.decodeStoredValues)(raw ?? null);
    }
    async save(guildId, plugin, values) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        const text = (0, adapterCommon_1.encodeStoredValues)(values);
        await this.client.hSet(this.key(guildId), plugin, text);
    }
    async remove(guildId, plugin) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        const key = this.key(guildId);
        if (plugin !== undefined) {
            const removed = await this.client.hDel(key, plugin);
            return Number.isFinite(removed) ? Math.max(0, removed) : 0;
        }
        const count = await this.client.hLen(key);
        if (!Number.isFinite(count) || count <= 0)
            return 0;
        await this.client.del(key);
        return count;
    }
}
exports.RedisConfigStore = RedisConfigStore;
