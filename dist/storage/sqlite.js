"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SqliteConfigStore = void 0;
const adapterCommon_1 = require("./adapterCommon");
const types_1 = require("./types");
function changedRows(result) {
    if (typeof result === "number")
        return result;
    if (result && typeof result === "object") {
        const changes = result.changes;
        if (typeof changes === "number")
            return changes;
    }
    return 0;
}
/** Turns a synchronous driver error or validation error into a rejected promise. */
function guard(fn) {
    try {
        return Promise.resolve(fn());
    }
    catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
}
/**
 * Keeps per-guild plugin config in a SQLite table, one row per guild and
 * plugin. No driver is bundled: pass a better-sqlite3 database, a node:sqlite
 * `DatabaseSync`, or anything with the same `exec` and `prepare` calls.
 */
class SqliteConfigStore {
    db;
    table;
    constructor(db, options = {}) {
        this.db = db;
        this.table = (0, adapterCommon_1.assertIdentifier)(options.table ?? "djs_plugin_config", "table");
        this.db.exec(`CREATE TABLE IF NOT EXISTS ${this.table} (` +
            "guild_id TEXT NOT NULL, " +
            "plugin TEXT NOT NULL, " +
            "config TEXT NOT NULL, " +
            "updated_at INTEGER NOT NULL, " +
            "PRIMARY KEY (guild_id, plugin))");
    }
    load(guildId, plugin) {
        return guard(() => {
            (0, types_1.assertStoreKey)(guildId, plugin);
            const row = this.db.prepare(`SELECT config FROM ${this.table} WHERE guild_id = ? AND plugin = ?`).get(guildId, plugin);
            const raw = row && typeof row === "object" ? row.config : undefined;
            return (0, adapterCommon_1.decodeStoredValues)(raw);
        });
    }
    save(guildId, plugin, values) {
        return guard(() => {
            (0, types_1.assertStoreKey)(guildId, plugin);
            const text = (0, adapterCommon_1.encodeStoredValues)(values);
            this.db
                .prepare(`INSERT INTO ${this.table} (guild_id, plugin, config, updated_at) VALUES (?, ?, ?, ?) ` +
                "ON CONFLICT (guild_id, plugin) DO UPDATE SET config = excluded.config, updated_at = excluded.updated_at")
                .run(guildId, plugin, text, Date.now());
        });
    }
    remove(guildId, plugin) {
        return guard(() => {
            (0, types_1.assertStoreKey)(guildId, plugin);
            const statement = this.db.prepare(plugin === undefined
                ? `DELETE FROM ${this.table} WHERE guild_id = ?`
                : `DELETE FROM ${this.table} WHERE guild_id = ? AND plugin = ?`);
            const result = plugin === undefined ? statement.run(guildId) : statement.run(guildId, plugin);
            return changedRows(result);
        });
    }
}
exports.SqliteConfigStore = SqliteConfigStore;
