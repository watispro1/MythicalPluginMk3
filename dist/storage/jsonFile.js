"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JsonFileConfigStore = void 0;
const promises_1 = require("node:fs/promises");
const node_path_1 = require("node:path");
const types_1 = require("./types");
/**
 * Persists per-guild plugin config to a single JSON file on disk. Writes are
 * serialized and atomic (write temp file, then rename) so a crash mid-write
 * cannot leave a half-written file. Suitable for single-process bots.
 */
class JsonFileConfigStore {
    filePath;
    pretty;
    data = null;
    loading = null;
    writeQueue = Promise.resolve();
    tmpSeq = 0;
    constructor(filePath, options = {}) {
        if (typeof filePath !== "string" || !filePath.trim())
            throw new TypeError("JsonFileConfigStore needs a file path");
        this.filePath = filePath;
        this.pretty = options.pretty ?? true;
    }
    async load(guildId, plugin) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        const data = await this.ensureLoaded();
        const stored = data.get(guildId)?.get(plugin);
        return stored ? structuredClone(stored) : null;
    }
    async save(guildId, plugin, values) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        const copy = structuredClone(values);
        return this.enqueue(async () => {
            const data = await this.ensureLoaded();
            let guild = data.get(guildId);
            if (!guild) {
                guild = new Map();
                data.set(guildId, guild);
            }
            guild.set(plugin, copy);
            await this.flush(data);
        });
    }
    async remove(guildId, plugin) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        return this.enqueue(async () => {
            const data = await this.ensureLoaded();
            const guild = data.get(guildId);
            if (!guild)
                return 0;
            let removed = 0;
            if (plugin === undefined) {
                removed = guild.size;
                data.delete(guildId);
            }
            else if (guild.delete(plugin)) {
                removed = 1;
                if (guild.size === 0)
                    data.delete(guildId);
            }
            if (removed > 0)
                await this.flush(data);
            return removed;
        });
    }
    ensureLoaded() {
        if (this.data)
            return Promise.resolve(this.data);
        if (!this.loading) {
            this.loading = this.readDisk().then((loaded) => {
                this.data = loaded;
                return loaded;
            }, (error) => {
                this.loading = null;
                throw error;
            });
        }
        return this.loading;
    }
    async readDisk() {
        const out = new Map();
        let raw;
        try {
            raw = await (0, promises_1.readFile)(this.filePath, "utf8");
        }
        catch (error) {
            if (error?.code === "ENOENT")
                return out;
            throw error;
        }
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
            return out;
        for (const [guildId, plugins] of Object.entries(parsed)) {
            if (!plugins || typeof plugins !== "object" || Array.isArray(plugins))
                continue;
            const guildMap = new Map();
            for (const [plugin, values] of Object.entries(plugins)) {
                if (values && typeof values === "object" && !Array.isArray(values)) {
                    guildMap.set(plugin, structuredClone(values));
                }
            }
            if (guildMap.size > 0)
                out.set(guildId, guildMap);
        }
        return out;
    }
    enqueue(fn) {
        const run = this.writeQueue.catch(() => undefined).then(fn);
        this.writeQueue = run.then(() => undefined, () => undefined);
        return run;
    }
    async flush(data) {
        const obj = {};
        for (const [guildId, plugins] of data) {
            const guildObj = {};
            for (const [plugin, values] of plugins)
                guildObj[plugin] = values;
            obj[guildId] = guildObj;
        }
        const json = this.pretty ? `${JSON.stringify(obj, null, 2)}\n` : JSON.stringify(obj);
        await (0, promises_1.mkdir)((0, node_path_1.dirname)(this.filePath), { recursive: true });
        const tmp = `${this.filePath}.${process.pid}.${++this.tmpSeq}.tmp`;
        try {
            await (0, promises_1.writeFile)(tmp, json, "utf8");
            await (0, promises_1.rename)(tmp, this.filePath);
        }
        catch (error) {
            await (0, promises_1.unlink)(tmp).catch(() => undefined);
            throw error;
        }
    }
}
exports.JsonFileConfigStore = JsonFileConfigStore;
