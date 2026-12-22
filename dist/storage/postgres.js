"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PostgresConfigStore = void 0;
exports.ensurePostgresSchema = ensurePostgresSchema;
const adapterCommon_1 = require("./adapterCommon");
const types_1 = require("./types");
/**
 * Creates the config table when it does not exist, one row per guild and
 * plugin. Call once at start-up, before the first `load` or `save`:
 *
 * ```ts
 * await ensurePostgresSchema(pool);
 * const store = new PostgresConfigStore(pool);
 * ```
 */
async function ensurePostgresSchema(client, options = {}) {
    const table = (0, adapterCommon_1.assertIdentifier)(options.table ?? "djs_plugin_config", "table");
    await client.query(`CREATE TABLE IF NOT EXISTS ${table} (` +
        "guild_id TEXT NOT NULL, " +
        "plugin TEXT NOT NULL, " +
        "config JSONB NOT NULL, " +
        "updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), " +
        "PRIMARY KEY (guild_id, plugin))");
}
/**
 * Keeps per-guild plugin config in a Postgres table, one row per guild and
 * plugin. Values are stored as JSONB. No driver is bundled: pass a `pg` Pool
 * or Client, or a wrapper with the same `query` method.
 */
class PostgresConfigStore {
    client;
    table;
    constructor(client, options = {}) {
        this.client = client;
        this.table = (0, adapterCommon_1.assertIdentifier)(options.table ?? "djs_plugin_config", "table");
    }
    async load(guildId, plugin) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        const result = await this.client.query(`SELECT config FROM ${this.table} WHERE guild_id = $1 AND plugin = $2`, [guildId, plugin]);
        return (0, adapterCommon_1.decodeStoredValues)(result.rows[0]?.config);
    }
    async save(guildId, plugin, values) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        const text = (0, adapterCommon_1.encodeStoredValues)(values);
        await this.client.query(`INSERT INTO ${this.table} (guild_id, plugin, config, updated_at) VALUES ($1, $2, $3::jsonb, now()) ` +
            "ON CONFLICT (guild_id, plugin) DO UPDATE SET config = EXCLUDED.config, updated_at = now()", [guildId, plugin, text]);
    }
    async remove(guildId, plugin) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        const result = plugin === undefined
            ? await this.client.query(`DELETE FROM ${this.table} WHERE guild_id = $1`, [guildId])
            : await this.client.query(`DELETE FROM ${this.table} WHERE guild_id = $1 AND plugin = $2`, [guildId, plugin]);
        const count = result.rowCount ?? 0;
        return Number.isFinite(count) ? Math.max(0, count) : 0;
    }
}
exports.PostgresConfigStore = PostgresConfigStore;
