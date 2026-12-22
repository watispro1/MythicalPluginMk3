import { type ConfigStore, type StoredConfig } from "./types.mjs";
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
/**
 * Keeps per-guild plugin config in a SQLite table, one row per guild and
 * plugin. No driver is bundled: pass a better-sqlite3 database, a node:sqlite
 * `DatabaseSync`, or anything with the same `exec` and `prepare` calls.
 */
export declare class SqliteConfigStore implements ConfigStore {
    private readonly db;
    private readonly table;
    constructor(db: SqliteDatabase, options?: SqliteConfigStoreOptions);
    load(guildId: string, plugin: string): Promise<StoredConfig | null>;
    save(guildId: string, plugin: string, values: StoredConfig): Promise<void>;
    remove(guildId: string, plugin?: string): Promise<number>;
}
