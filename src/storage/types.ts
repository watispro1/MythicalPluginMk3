/** Raw stored config for one plugin in one guild, before it is checked against the schema. */
export type StoredConfig = Readonly<Record<string, unknown>>;

/**
 * Where per-guild plugin config lives. The framework ships an in-memory store,
 * a JSON file store, and Mongo, SQLite, Redis and Postgres stores that take an
 * injected client; a fork can plug in anything that implements these three
 * calls.
 */
export interface ConfigStore {
  /** The stored values, or null when the guild never saved config for this plugin. */
  load(guildId: string, plugin: string): Promise<StoredConfig | null>;
  /** Replace the stored values for one plugin in one guild. */
  save(guildId: string, plugin: string, values: StoredConfig): Promise<void>;
  /** Delete one plugin's config, or every plugin's when `plugin` is omitted. Returns how many were removed. */
  remove(guildId: string, plugin?: string): Promise<number>;
}

const GUILD_ID = /^\d{17,20}$/;
const PLUGIN_KEY = /^[a-z0-9_-]{1,64}$/;

/** Rejects ids that could not have come from Discord or a plugin definition before they reach a database query. */
export function assertStoreKey(guildId: string, plugin?: string): void {
  if (typeof guildId !== "string" || !GUILD_ID.test(guildId)) throw new TypeError(`Invalid guild id: ${String(guildId)}`);
  if (plugin !== undefined && (typeof plugin !== "string" || !PLUGIN_KEY.test(plugin))) {
    throw new TypeError(`Invalid plugin key: ${String(plugin)}`);
  }
}
