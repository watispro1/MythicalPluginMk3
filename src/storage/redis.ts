import { decodeStoredValues, encodeStoredValues } from "./adapterCommon";
import { assertStoreKey, type ConfigStore, type StoredConfig } from "./types";

/**
 * The hash calls the Redis store makes. ioredis fits as is. With node-redis
 * v4, wrap `hSet` so it calls node-redis's object form
 * `hSet(key, { [field]: value })`; the other calls already match.
 */
export interface RedisHashClient {
  hGet(key: string, field: string): PromiseLike<string | null | undefined>;
  hSet(key: string, field: string, value: string): PromiseLike<unknown>;
  hDel(key: string, field: string): PromiseLike<number>;
  hLen(key: string): PromiseLike<number>;
  del(key: string): PromiseLike<number>;
}

export interface RedisConfigStoreOptions {
  /** Prefix of the hash key; default "mythical". The full key is `<prefix>:<guildId>`. */
  readonly prefix?: string;
}

const PREFIX = /^\S+$/;

/**
 * Keeps per-guild plugin config in one Redis hash per guild: key
 * `<prefix>:<guildId>`, field `<plugin>`, value JSON. No client is bundled.
 */
export class RedisConfigStore implements ConfigStore {
  private readonly prefix: string;

  constructor(private readonly client: RedisHashClient, options: RedisConfigStoreOptions = {}) {
    const prefix = options.prefix ?? "mythical";
    if (typeof prefix !== "string" || !PREFIX.test(prefix)) {
      throw new TypeError(`prefix must be a non-empty string without spaces: ${String(prefix)}`);
    }
    this.prefix = prefix;
  }

  private key(guildId: string): string {
    return `${this.prefix}:${guildId}`;
  }

  async load(guildId: string, plugin: string): Promise<StoredConfig | null> {
    assertStoreKey(guildId, plugin);
    const raw = await this.client.hGet(this.key(guildId), plugin);
    return decodeStoredValues(raw ?? null);
  }

  async save(guildId: string, plugin: string, values: StoredConfig): Promise<void> {
    assertStoreKey(guildId, plugin);
    const text = encodeStoredValues(values);
    await this.client.hSet(this.key(guildId), plugin, text);
  }

  async remove(guildId: string, plugin?: string): Promise<number> {
    assertStoreKey(guildId, plugin);
    const key = this.key(guildId);
    if (plugin !== undefined) {
      const removed = await this.client.hDel(key, plugin);
      return Number.isFinite(removed) ? Math.max(0, removed) : 0;
    }
    const count = await this.client.hLen(key);
    if (!Number.isFinite(count) || count <= 0) return 0;
    await this.client.del(key);
    return count;
  }
}
