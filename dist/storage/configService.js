"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConfigService = void 0;
const errors_1 = require("../errors");
const resolve_1 = require("../config/resolve");
const schema_1 = require("../config/schema");
/**
 * Per-guild config reads and writes with a small TTL cache. Concurrent reads
 * of the same key share one store call, and every write clears the key, so a
 * guild sees its own change at once.
 *
 * A read only caches its result while it is still the key's current read.
 * Writes, resets and invalidate() detach reads in flight, so a slow read can
 * never put an older value back.
 */
class ConfigService {
    store;
    cache = new Map();
    inFlight = new Map();
    ttlMs;
    maxEntries;
    now;
    /**
     * Writes and resets for one guild run one after another, so two updates in
     * this process can't overwrite each other and a reset can't be undone by a
     * save that was already on its way.
     */
    writes = new Map();
    constructor(store, options = {}) {
        this.store = store;
        const ttl = options.ttlMs ?? 60_000;
        const max = options.maxEntries ?? 10_000;
        if (!Number.isFinite(ttl))
            throw new TypeError("ConfigService: ttlMs must be a finite number");
        if (!Number.isFinite(max))
            throw new TypeError("ConfigService: maxEntries must be a finite number");
        this.ttlMs = Math.max(0, ttl);
        this.maxEntries = Math.max(1, Math.floor(max));
        this.now = options.now ?? Date.now;
    }
    /** The guild's config for a plugin, checked against the schema. A DM (null guild) gets the defaults. */
    async get(guildId, plugin, schema) {
        if (guildId === null)
            return { values: (0, schema_1.defaultsOf)(schema), issues: [] };
        return (0, resolve_1.resolveConfig)(schema, await this.raw(guildId, plugin));
    }
    /**
     * Merge `patch` into the stored config and save it. Throws
     * ConfigValidationError (and saves nothing) when any key is unknown or invalid.
     */
    async set(guildId, plugin, schema, patch) {
        return (await this.update(guildId, plugin, schema, patch)).values;
    }
    /**
     * Like set(), and also returns the config as it was just before this save.
     * `patch` may be a function of the current config; it runs in the guild's
     * write queue, so a read-modify-write can't lose a concurrent update.
     */
    async update(guildId, plugin, schema, patch, options = {}) {
        if (typeof patch !== "function") {
            const early = (0, resolve_1.checkPatch)(schema, patch);
            if (early.issues.length)
                throw new errors_1.ConfigValidationError(plugin, early.issues);
        }
        return this.serialize(guildId, async () => {
            const previous = (0, resolve_1.resolveConfig)(schema, await this.load(guildId, plugin)).values;
            const checked = (0, resolve_1.checkPatch)(schema, typeof patch === "function" ? patch(previous) : patch);
            if (checked.issues.length)
                throw new errors_1.ConfigValidationError(plugin, checked.issues);
            const next = { ...previous, ...checked.values };
            const crossIssues = options.validate?.(Object.freeze({ ...next })) ?? [];
            if (crossIssues.length)
                throw new errors_1.ConfigValidationError(plugin, crossIssues);
            this.invalidate(guildId, plugin);
            await this.store.save(guildId, plugin, next);
            // Again after the save: a read that started while it was in flight may have loaded the old value.
            this.invalidate(guildId, plugin);
            return { values: Object.freeze(next), previous };
        });
    }
    /**
     * Drop stored config (one plugin or all) and its cache entries. Waits for
     * any save already queued for the guild, so that save can't bring the
     * config back afterwards.
     */
    async reset(guildId, plugin) {
        return this.serialize(guildId, async () => {
            this.invalidate(guildId, plugin);
            const removed = await this.store.remove(guildId, plugin);
            this.invalidate(guildId, plugin);
            return removed;
        });
    }
    /**
     * Forget cached config, e.g. after another process changed it. Reads still
     * in flight are detached: they finish for whoever is already waiting on
     * them, but they don't fill the cache and later reads start fresh.
     */
    invalidate(guildId, plugin) {
        const matches = (key) => {
            if (guildId === undefined)
                return true;
            if (plugin !== undefined)
                return key === `${guildId}:${plugin}`;
            return key.startsWith(`${guildId}:`);
        };
        for (const key of [...this.cache.keys()])
            if (matches(key))
                this.cache.delete(key);
        for (const key of [...this.inFlight.keys()])
            if (matches(key))
                this.inFlight.delete(key);
    }
    /**
     * What the store holds for one plugin in one guild, unchecked (through the
     * cache), or null when nothing was saved. For exports and admin tooling.
     */
    async stored(guildId, plugin) {
        const stored = await this.raw(guildId, plugin);
        return stored === null ? null : structuredClone(stored);
    }
    get cacheSize() {
        return this.cache.size;
    }
    serialize(key, write) {
        const previous = this.writes.get(key) ?? Promise.resolve();
        const run = previous.catch(() => undefined).then(write);
        const settled = run.catch(() => undefined);
        this.writes.set(key, settled);
        void settled.then(() => {
            if (this.writes.get(key) === settled)
                this.writes.delete(key);
        });
        return run;
    }
    async raw(guildId, plugin) {
        const key = `${guildId}:${plugin}`;
        const hit = this.cache.get(key);
        if (hit && hit.expiresAt > this.now()) {
            // Move it to the newest end, so eviction drops the least recently used guilds first.
            this.cache.delete(key);
            this.cache.set(key, hit);
            return hit.stored;
        }
        if (hit)
            this.cache.delete(key);
        const pending = this.inFlight.get(key);
        if (pending)
            return pending;
        const request = this.load(guildId, plugin)
            .then((stored) => {
            if (this.ttlMs > 0 && this.inFlight.get(key) === request)
                this.remember(key, stored);
            return stored;
        })
            .finally(() => {
            if (this.inFlight.get(key) === request)
                this.inFlight.delete(key);
        });
        this.inFlight.set(key, request);
        return request;
    }
    load(guildId, plugin) {
        return this.store.load(guildId, plugin);
    }
    remember(key, stored) {
        if (this.cache.size >= this.maxEntries) {
            // Expired entries go first; when none are, the least recently used one does.
            const now = this.now();
            for (const [k, entry] of this.cache)
                if (entry.expiresAt <= now)
                    this.cache.delete(k);
            if (this.cache.size >= this.maxEntries) {
                const oldest = this.cache.keys().next();
                if (!oldest.done)
                    this.cache.delete(oldest.value);
            }
        }
        this.cache.set(key, { stored, expiresAt: this.now() + this.ttlMs });
    }
}
exports.ConfigService = ConfigService;
