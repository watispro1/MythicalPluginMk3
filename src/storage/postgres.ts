import { assertIdentifier, decodeStoredValues, encodeStoredValues } from "./adapterCommon";
import { assertStoreKey, type ConfigStore, type StoredConfig } from "./types";

/** One query result: the `pg` package's QueryResult fits. */
export interface PostgresQueryResult {
  readonly rows: readonly Record<string, unknown>[];
  readonly rowCount?: number | null;
}

/**
 * The one call the Postgres store makes: `pg`'s Pool or Client, or anything
 * with the same `query(text, params)` method.
 */
export interface PostgresClient {
  query(text: string, params?: readonly unknown[]): PromiseLike<PostgresQueryResult>;
}

export interface PostgresConfigStoreOptions {
  /** Table name; default "djs_plugin_config". Create it with `ensurePostgresSchema()`. */
  readonly table?: string;
}

/**
 * Creates the config table when it does not exist, one row per guild and
 * plugin. Call once at start-up, before the first `load` or `save`:
 *
 * ```ts
 * await ensurePostgresSchema(pool);
 * const store = new PostgresConfigStore(pool);
 * ```
 */
export async function ensurePostgresSchema(client: PostgresClient, options: PostgresConfigStoreOptions = {}): Promise<void> {
  const table = assertIdentifier(options.table ?? "djs_plugin_config", "table");
  await client.query(
    `CREATE TABLE IF NOT EXISTS ${table} (` +
      "guild_id TEXT NOT NULL, " +
      "plugin TEXT NOT NULL, " +
      "config JSONB NOT NULL, " +
      "updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), " +
      "PRIMARY KEY (guild_id, plugin))",
  );
}

/**
 * Keeps per-guild plugin config in a Postgres table, one row per guild and
 * plugin. Values are stored as JSONB. No driver is bundled: pass a `pg` Pool
 * or Client, or a wrapper with the same `query` method.
 */
export class PostgresConfigStore implements ConfigStore {
  private readonly table: string;

  constructor(private readonly client: PostgresClient, options: PostgresConfigStoreOptions = {}) {
    this.table = assertIdentifier(options.table ?? "djs_plugin_config", "table");
  }

  async load(guildId: string, plugin: string): Promise<StoredConfig | null> {
    assertStoreKey(guildId, plugin);
    const result = await this.client.query(`SELECT config FROM ${this.table} WHERE guild_id = $1 AND plugin = $2`, [guildId, plugin]);
    return decodeStoredValues(result.rows[0]?.config);
  }

  async save(guildId: string, plugin: string, values: StoredConfig): Promise<void> {
    assertStoreKey(guildId, plugin);
    const text = encodeStoredValues(values);
    await this.client.query(
      `INSERT INTO ${this.table} (guild_id, plugin, config, updated_at) VALUES ($1, $2, $3::jsonb, now()) ` +
        "ON CONFLICT (guild_id, plugin) DO UPDATE SET config = EXCLUDED.config, updated_at = now()",
      [guildId, plugin, text],
    );
  }

  async remove(guildId: string, plugin?: string): Promise<number> {
    assertStoreKey(guildId, plugin);
    const result =
      plugin === undefined
        ? await this.client.query(`DELETE FROM ${this.table} WHERE guild_id = $1`, [guildId])
        : await this.client.query(`DELETE FROM ${this.table} WHERE guild_id = $1 AND plugin = $2`, [guildId, plugin]);
    const count = result.rowCount ?? 0;
    return Number.isFinite(count) ? Math.max(0, count) : 0;
  }
}
