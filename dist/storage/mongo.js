"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MongoConfigStore = void 0;
const schema_1 = require("../config/schema");
const types_1 = require("./types");
function assertSafeValue(value, path) {
    if (Array.isArray(value)) {
        value.forEach((entry, index) => assertSafeValue(entry, `${path}[${index}]`));
        return;
    }
    if (!value || typeof value !== "object")
        return;
    for (const [key, entry] of Object.entries(value)) {
        if ((0, schema_1.isUnsafeKey)(key))
            throw new TypeError(`Refusing to store unsafe key "${key}" in ${path}`);
        assertSafeValue(entry, `${path}.${key}`);
    }
}
/** One document per guild and plugin: `{ guildId, plugin, values, updatedAt }`. Index `{ guildId: 1, plugin: 1 }` unique. */
class MongoConfigStore {
    collection;
    constructor(collection) {
        this.collection = collection;
    }
    async load(guildId, plugin) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        const doc = await this.collection.findOne({ guildId, plugin });
        const values = doc?.values;
        if (values === undefined || values === null)
            return null;
        if (typeof values !== "object" || Array.isArray(values))
            return null;
        return values;
    }
    async save(guildId, plugin, values) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        assertSafeValue(values, "values");
        await this.collection.updateOne({ guildId, plugin }, { $set: { values, updatedAt: new Date() } }, { upsert: true });
    }
    async remove(guildId, plugin) {
        (0, types_1.assertStoreKey)(guildId, plugin);
        const result = await this.collection.deleteMany(plugin === undefined ? { guildId } : { guildId, plugin });
        return result.deletedCount ?? 0;
    }
}
exports.MongoConfigStore = MongoConfigStore;
