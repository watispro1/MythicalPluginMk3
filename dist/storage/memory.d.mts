import { type ConfigStore, type StoredConfig } from "./types.mjs";
/** Keeps config in a Map. Values are copied in and out, so callers can't mutate what is stored. */
export declare class MemoryConfigStore implements ConfigStore {
    private readonly data;
    /** How many times load() reached the store; tests use it to check caching. */
    loads: number;
    load(guildId: string, plugin: string): Promise<StoredConfig | null>;
    save(guildId: string, plugin: string, values: StoredConfig): Promise<void>;
    remove(guildId: string, plugin?: string): Promise<number>;
}
