import { type ConfigStore, type StoredConfig } from "./types.mjs";
interface ConfigDocFilter {
    guildId: string;
    plugin?: string;
}
/**
 * The few collection calls the Mongo store makes. A native driver collection
 * fits as is; with Mongoose, wrap the model (see the README) so findOne
 * returns a plain object.
 */
export interface MongoConfigCollection {
    findOne(filter: ConfigDocFilter): PromiseLike<{
        values?: unknown;
    } | null>;
    updateOne(filter: ConfigDocFilter, update: {
        $set: {
            values: StoredConfig;
            updatedAt: Date;
        };
    }, options: {
        upsert: true;
    }): PromiseLike<unknown>;
    deleteMany(filter: ConfigDocFilter): PromiseLike<{
        deletedCount?: number;
    }>;
}
/** One document per guild and plugin: `{ guildId, plugin, values, updatedAt }`. Index `{ guildId: 1, plugin: 1 }` unique. */
export declare class MongoConfigStore implements ConfigStore {
    private readonly collection;
    constructor(collection: MongoConfigCollection);
    load(guildId: string, plugin: string): Promise<StoredConfig | null>;
    save(guildId: string, plugin: string, values: StoredConfig): Promise<void>;
    remove(guildId: string, plugin?: string): Promise<number>;
}
export {};
