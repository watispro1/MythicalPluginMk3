import { type Issue } from "../errors.mjs";
import { type ResolvedConfig } from "../config/resolve.mjs";
import { type ConfigOf, type ConfigSchema } from "../config/schema.mjs";
import type { ConfigStore, StoredConfig } from "./types.mjs";
export interface ConfigServiceOptions {
    /** How long a loaded config is reused before the store is asked again. Default 60 seconds; 0 turns caching off. */
    readonly ttlMs?: number;
    /** Most cached entries kept; expired entries go first, then the least recently used. Default 10,000. */
    readonly maxEntries?: number;
    readonly now?: () => number;
}
/**
 * Per-guild config reads and writes with a small TTL cache. Concurrent reads
 * of the same key share one store call, and every write clears the key, so a
 * guild sees its own change at once.
 *
 * A read only caches its result while it is still the key's current read.
 * Writes, resets and invalidate() detach reads in flight, so a slow read can
 * never put an older value back.
 */
export declare class ConfigService {
    private readonly store;
    private readonly cache;
    private readonly inFlight;
    private readonly ttlMs;
    private readonly maxEntries;
    private readonly now;
    /**
     * Writes and resets for one guild run one after another, so two updates in
     * this process can't overwrite each other and a reset can't be undone by a
     * save that was already on its way.
     */
    private readonly writes;
    constructor(store: ConfigStore, options?: ConfigServiceOptions);
    /** The guild's config for a plugin, checked against the schema. A DM (null guild) gets the defaults. */
    get<S extends ConfigSchema>(guildId: string | null, plugin: string, schema: S): Promise<ResolvedConfig<S>>;
    /**
     * Merge `patch` into the stored config and save it. Throws
     * ConfigValidationError (and saves nothing) when any key is unknown or invalid.
     */
    set<S extends ConfigSchema>(guildId: string, plugin: string, schema: S, patch: Readonly<Record<string, unknown>>): Promise<ConfigOf<S>>;
    /**
     * Like set(), and also returns the config as it was just before this save.
     * `patch` may be a function of the current config; it runs in the guild's
     * write queue, so a read-modify-write can't lose a concurrent update.
     */
    update<S extends ConfigSchema>(guildId: string, plugin: string, schema: S, patch: Readonly<Record<string, unknown>> | ((current: ConfigOf<S>) => Readonly<Record<string, unknown>>), options?: {
        readonly validate?: (values: ConfigOf<S>) => readonly Issue[];
    }): Promise<{
        values: ConfigOf<S>;
        previous: ConfigOf<S>;
    }>;
    /**
     * Drop stored config (one plugin or all) and its cache entries. Waits for
     * any save already queued for the guild, so that save can't bring the
     * config back afterwards.
     */
    reset(guildId: string, plugin?: string): Promise<number>;
    /**
     * Forget cached config, e.g. after another process changed it. Reads still
     * in flight are detached: they finish for whoever is already waiting on
     * them, but they don't fill the cache and later reads start fresh.
     */
    invalidate(guildId?: string, plugin?: string): void;
    /**
     * What the store holds for one plugin in one guild, unchecked (through the
     * cache), or null when nothing was saved. For exports and admin tooling.
     */
    stored(guildId: string, plugin: string): Promise<StoredConfig | null>;
    get cacheSize(): number;
    private serialize;
    private raw;
    private load;
    private remember;
}
