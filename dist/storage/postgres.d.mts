import { type ConfigStore, type StoredConfig } from "./types.mjs";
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
export declare function ensurePostgresSchema(client: PostgresClient, options?: PostgresConfigStoreOptions): Promise<void>;
/**
 * Keeps per-guild plugin config in a Postgres table, one row per guild and
 * plugin. Values are stored as JSONB. No driver is bundled: pass a `pg` Pool
 * or Client, or a wrapper with the same `query` method.
 */
export declare class PostgresConfigStore implements ConfigStore {
    private readonly client;
    private readonly table;
    constructor(client: PostgresClient, options?: PostgresConfigStoreOptions);
    load(guildId: string, plugin: string): Promise<StoredConfig | null>;
    save(guildId: string, plugin: string, values: StoredConfig): Promise<void>;
    remove(guildId: string, plugin?: string): Promise<number>;
}
