import { assertIdentifier, decodeStoredValues, encodeStoredValues } from "./adapterCommon";
import { assertStoreKey, type ConfigStore, type StoredConfig } from "./types";

/** The statement calls the SQLite store makes. better-sqlite3 and node:sqlite both fit. */
export interface SqliteStatement {
  get(...params: unknown[]): unknown;
  run(...params: unknown[]): unknown;
}

/** The database calls the SQLite store makes. Pass a better-sqlite3 or node:sqlite Database. */
export interface SqliteDatabase {
  exec(sql: string): unknown;
  prepare(sql: string): SqliteStatement;
}

export interface SqliteConfigStoreOptions {
  /** Table name; default "djs_plugin_config". Created when the store is built if missing. */
  readonly table?: string;
}

function changedRows(result: unknown): number {
  if (typeof result === "number") return result;
  if (result && typeof result === "object") {
    const changes = (result as { changes?: unknown }).changes;
    if (typeof changes === "number") return changes;
  }
  return 0;
}

/** Turns a synchronous driver error or validation error into a rejected promise. */
function guard<T>(fn: () => T): Promise<T> {
  try {
    return Promise.resolve(fn());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

/**
 * Keeps per-guild plugin config in a SQLite table, one row per guild and
 * plugin. No driver is bundled: pass a better-sqlite3 database, a node:sqlite
 * `DatabaseSync`, or anything with the same `exec` and `prepare` calls.
 */
export class SqliteConfigStore implements ConfigStore {
  private readonly table: string;

  constructor(private readonly db: SqliteDatabase, options: SqliteConfigStoreOptions = {}) {
    this.table = assertIdentifier(options.table ?? "djs_plugin_config", "table");
    this.db.exec(
      `CREATE TABLE IF NOT EXISTS ${this.table} (` +
        "guild_id TEXT NOT NULL, " +
        "plugin TEXT NOT NULL, " +
        "config TEXT NOT NULL, " +
        "updated_at INTEGER NOT NULL, " +
        "PRIMARY KEY (guild_id, plugin))",
    );
  }

  load(guildId: string, plugin: string): Promise<StoredConfig | null> {
    return guard(() => {
      assertStoreKey(guildId, plugin);
      const row = this.db.prepare(`SELECT config FROM ${this.table} WHERE guild_id = ? AND plugin = ?`).get(guildId, plugin);
      const raw = row && typeof row === "object" ? (row as { config?: unknown }).config : undefined;
      return decodeStoredValues(raw);
    });
  }

  save(guildId: string, plugin: string, values: StoredConfig): Promise<void> {
    return guard(() => {
      assertStoreKey(guildId, plugin);
      const text = encodeStoredValues(values);
      this.db
        .prepare(
          `INSERT INTO ${this.table} (guild_id, plugin, config, updated_at) VALUES (?, ?, ?, ?) ` +
            "ON CONFLICT (guild_id, plugin) DO UPDATE SET config = excluded.config, updated_at = excluded.updated_at",
        )
        .run(guildId, plugin, text, Date.now());
    });
  }

  remove(guildId: string, plugin?: string): Promise<number> {
    return guard(() => {
      assertStoreKey(guildId, plugin);
      const statement = this.db.prepare(
        plugin === undefined
          ? `DELETE FROM ${this.table} WHERE guild_id = ?`
          : `DELETE FROM ${this.table} WHERE guild_id = ? AND plugin = ?`,
      );
      const result = plugin === undefined ? statement.run(guildId) : statement.run(guildId, plugin);
      return changedRows(result);
    });
  }
}
