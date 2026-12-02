import { isUnsafeKey } from "../config/schema";
import { assertStoreKey, type ConfigStore, type StoredConfig } from "./types";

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
  findOne(filter: ConfigDocFilter): PromiseLike<{ values?: unknown } | null>;
  updateOne(
    filter: ConfigDocFilter,
    update: { $set: { values: StoredConfig; updatedAt: Date } },
    options: { upsert: true },
  ): PromiseLike<unknown>;
  deleteMany(filter: ConfigDocFilter): PromiseLike<{ deletedCount?: number }>;
}

function assertSafeValue(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertSafeValue(entry, `${path}[${index}]`));
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, entry] of Object.entries(value)) {
    if (isUnsafeKey(key)) throw new TypeError(`Refusing to store unsafe key "${key}" in ${path}`);
    assertSafeValue(entry, `${path}.${key}`);
  }
}

/** One document per guild and plugin: `{ guildId, plugin, values, updatedAt }`. Index `{ guildId: 1, plugin: 1 }` unique. */
export class MongoConfigStore implements ConfigStore {
  constructor(private readonly collection: MongoConfigCollection) {}

  async load(guildId: string, plugin: string): Promise<StoredConfig | null> {
    assertStoreKey(guildId, plugin);
    const doc = await this.collection.findOne({ guildId, plugin });
    const values = doc?.values;
    if (values === undefined || values === null) return null;
    if (typeof values !== "object" || Array.isArray(values)) return null;
    return values as StoredConfig;
  }

  async save(guildId: string, plugin: string, values: StoredConfig): Promise<void> {
    assertStoreKey(guildId, plugin);
    assertSafeValue(values, "values");
    await this.collection.updateOne({ guildId, plugin }, { $set: { values, updatedAt: new Date() } }, { upsert: true });
  }

  async remove(guildId: string, plugin?: string): Promise<number> {
    assertStoreKey(guildId, plugin);
    const result = await this.collection.deleteMany(plugin === undefined ? { guildId } : { guildId, plugin });
    return result.deletedCount ?? 0;
  }
}
