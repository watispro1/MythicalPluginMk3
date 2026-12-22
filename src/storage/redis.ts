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
  /** Prefix of the hash key; default "djs_plugin". The full key is `<prefix>:<guildId>`. */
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
    const prefix = options.prefix ?? "djs_plugin";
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

/**
 * Minimal Redis client surface for distributed cooldowns. Matches ioredis
 * directly (`set(key, "1", "PX", ms, "NX")`, `pttl(key)`, `del(...keys)`).
 * For node-redis v4, wrap `set` to pass `{ PX: ttlMs, NX: true }` and forward
 * `pttl` to `pTTL`.
 */
export interface RedisCooldownClient {
  set(key: string, value: string, pxMode: "PX", ttlMs: number, nxMode: "NX"): PromiseLike<unknown>;
  pttl(key: string): PromiseLike<number>;
  del(...keys: string[]): PromiseLike<number>;
  keys?(pattern: string): PromiseLike<readonly string[]>;
}

export interface RedisCooldownStoreOptions {
  /** Key prefix; default "djs_plugin:cd". Full key is `<prefix>:<cooldownKey>`. */
  readonly prefix?: string;
}

/**
 * Distributed cooldown store backed by Redis atomic `SET ... PX ... NX` and `PTTL`.
 */
export class RedisCooldownStore {
  private readonly prefix: string;

  constructor(private readonly client: RedisCooldownClient, options: RedisCooldownStoreOptions = {}) {
    const prefix = options.prefix ?? "djs_plugin:cd";
    if (typeof prefix !== "string" || !PREFIX.test(prefix)) {
      throw new TypeError(`prefix must be a non-empty string without spaces: ${String(prefix)}`);
    }
    this.prefix = prefix;
  }

  private fullKey(key: string): string {
    return `${this.prefix}:${key}`;
  }

  async reserve(key: string, ms: number): Promise<number | null> {
    if (ms <= 0) return null;
    const ttl = Math.max(1, Math.ceil(ms));
    const full = this.fullKey(key);
    const res = await this.client.set(full, "1", "PX", ttl, "NX");
    if (res === "OK" || res === true) return null;
    const left = await this.client.pttl(full);
    if (!Number.isFinite(left) || left <= 0) return 1;
    return Math.max(1, Math.ceil(left / 1000));
  }

  async release(key: string): Promise<void> {
    await this.client.del(this.fullKey(key));
  }

  async remaining(key: string): Promise<number> {
    const left = await this.client.pttl(this.fullKey(key));
    return Number.isFinite(left) && left > 0 ? left : 0;
  }

  async clear(prefix?: string): Promise<number> {
    if (typeof this.client.keys !== "function") return 0;
    const pattern = prefix ? `${this.prefix}:${prefix}*` : `${this.prefix}:*`;
    const matched = await this.client.keys(pattern);
    if (!matched.length) return 0;
    const removed = await this.client.del(...matched);
    return Number.isFinite(removed) ? Math.max(0, removed) : 0;
  }
}
