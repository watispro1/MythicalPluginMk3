import { type ConfigStore, type StoredConfig } from "./types.mjs";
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
/**
 * Keeps per-guild plugin config in one Redis hash per guild: key
 * `<prefix>:<guildId>`, field `<plugin>`, value JSON. No client is bundled.
 */
export declare class RedisConfigStore implements ConfigStore {
    private readonly client;
    private readonly prefix;
    constructor(client: RedisHashClient, options?: RedisConfigStoreOptions);
    private key;
    load(guildId: string, plugin: string): Promise<StoredConfig | null>;
    save(guildId: string, plugin: string, values: StoredConfig): Promise<void>;
    remove(guildId: string, plugin?: string): Promise<number>;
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
export declare class RedisCooldownStore {
    private readonly client;
    private readonly prefix;
    constructor(client: RedisCooldownClient, options?: RedisCooldownStoreOptions);
    private fullKey;
    reserve(key: string, ms: number): Promise<number | null>;
    release(key: string): Promise<void>;
    remaining(key: string): Promise<number>;
    clear(prefix?: string): Promise<number>;
}
