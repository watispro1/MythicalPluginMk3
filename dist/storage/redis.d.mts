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
    /** Prefix of the hash key; default "mythical". The full key is `<prefix>:<guildId>`. */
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
