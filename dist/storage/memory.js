"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MemoryConfigStore = void 0;
const types_1 = require("./types");
/** Keeps config in a Map. Values are copied in and out, so callers can't mutate what is stored. */
class MemoryConfigStore {
    data = new Map();
    /** How many times load() reached the store; tests use it to check caching. */
    loads = 0;
    load(guildId, plugin) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        this.loads += 1;
        const stored = this.data.get(guildId)?.get(plugin);
        return Promise.resolve(stored ? structuredClone(stored) : null);
    }
    save(guildId, plugin, values) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        let guild = this.data.get(guildId);
        if (!guild) {
            guild = new Map();
            this.data.set(guildId, guild);
        }
        guild.set(plugin, structuredClone(values));
        return Promise.resolve();
    }
    remove(guildId, plugin) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        const guild = this.data.get(guildId);
        if (!guild)
            return Promise.resolve(0);
        if (plugin === undefined) {
            this.data.delete(guildId);
            return Promise.resolve(guild.size);
        }
        return Promise.resolve(guild.delete(plugin) ? 1 : 0);
    }
}
exports.MemoryConfigStore = MemoryConfigStore;
