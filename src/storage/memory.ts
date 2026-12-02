import { assertStoreKey, type ConfigStore, type StoredConfig } from "./types";

/** Keeps config in a Map. Values are copied in and out, so callers can't mutate what is stored. */
export class MemoryConfigStore implements ConfigStore {
  private readonly data = new Map<string, Map<string, StoredConfig>>();
  /** How many times load() reached the store; tests use it to check caching. */
  loads = 0;

  load(guildId: string, plugin: string): Promise<StoredConfig | null> {
    assertStoreKey(guildId, plugin);
    this.loads += 1;
    const stored = this.data.get(guildId)?.get(plugin);
    return Promise.resolve(stored ? structuredClone(stored) : null);
  }

  save(guildId: string, plugin: string, values: StoredConfig): Promise<void> {
    assertStoreKey(guildId, plugin);
    let guild = this.data.get(guildId);
    if (!guild) {
      guild = new Map();
      this.data.set(guildId, guild);
    }
    guild.set(plugin, structuredClone(values));
    return Promise.resolve();
  }

  remove(guildId: string, plugin?: string): Promise<number> {
    assertStoreKey(guildId, plugin);
    const guild = this.data.get(guildId);
    if (!guild) return Promise.resolve(0);
    if (plugin === undefined) {
      this.data.delete(guildId);
      return Promise.resolve(guild.size);
    }
    return Promise.resolve(guild.delete(plugin) ? 1 : 0);
  }
}
