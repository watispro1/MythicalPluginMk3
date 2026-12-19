import { type ConfigStore, type StoredConfig } from "./types.mjs";
export interface JsonFileConfigStoreOptions {
    /** Pretty-print JSON with 2-space indentation. Default true. */
    readonly pretty?: boolean;
}
/**
 * Persists per-guild plugin config to a single JSON file on disk. Writes are
 * serialized and atomic (write temp file, then rename) so a crash mid-write
 * cannot leave a half-written file. Suitable for single-process bots.
 */
export declare class JsonFileConfigStore implements ConfigStore {
    private readonly filePath;
    private readonly pretty;
    private data;
    private loading;
    private writeQueue;
    private tmpSeq;
    constructor(filePath: string, options?: JsonFileConfigStoreOptions);
    load(guildId: string, plugin: string): Promise<StoredConfig | null>;
    save(guildId: string, plugin: string, values: StoredConfig): Promise<void>;
    remove(guildId: string, plugin?: string): Promise<number>;
    private ensureLoaded;
    private readDisk;
    private enqueue;
    private flush;
}
