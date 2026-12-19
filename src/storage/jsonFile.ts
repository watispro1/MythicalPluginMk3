import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { assertStoreKey, type ConfigStore, type StoredConfig } from "./types";

export interface JsonFileConfigStoreOptions {
  /** Pretty-print JSON with 2-space indentation. Default true. */
  readonly pretty?: boolean;
}

/**
 * Persists per-guild plugin config to a single JSON file on disk. Writes are
 * serialized and atomic (write temp file, then rename) so a crash mid-write
 * cannot leave a half-written file. Suitable for single-process bots.
 */
export class JsonFileConfigStore implements ConfigStore {
  private readonly filePath: string;
  private readonly pretty: boolean;
  private data: Map<string, Map<string, StoredConfig>> | null = null;
  private loading: Promise<Map<string, Map<string, StoredConfig>>> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();
  private tmpSeq = 0;

  constructor(filePath: string, options: JsonFileConfigStoreOptions = {}) {
    if (typeof filePath !== "string" || !filePath.trim()) throw new TypeError("JsonFileConfigStore needs a file path");
    this.filePath = filePath;
    this.pretty = options.pretty ?? true;
  }

  async load(guildId: string, plugin: string): Promise<StoredConfig | null> {
    assertStoreKey(guildId, plugin);
    const data = await this.ensureLoaded();
    const stored = data.get(guildId)?.get(plugin);
    return stored ? structuredClone(stored) : null;
  }

  async save(guildId: string, plugin: string, values: StoredConfig): Promise<void> {
    assertStoreKey(guildId, plugin);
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

  async remove(guildId: string, plugin?: string): Promise<number> {
    assertStoreKey(guildId, plugin);
    return this.enqueue(async () => {
      const data = await this.ensureLoaded();
      const guild = data.get(guildId);
      if (!guild) return 0;
      let removed = 0;
      if (plugin === undefined) {
        removed = guild.size;
        data.delete(guildId);
      } else if (guild.delete(plugin)) {
        removed = 1;
        if (guild.size === 0) data.delete(guildId);
      }
      if (removed > 0) await this.flush(data);
      return removed;
    });
  }

  private ensureLoaded(): Promise<Map<string, Map<string, StoredConfig>>> {
    if (this.data) return Promise.resolve(this.data);
    if (!this.loading) {
      this.loading = this.readDisk().then(
        (loaded) => {
          this.data = loaded;
          return loaded;
        },
        (error) => {
          this.loading = null;
          throw error;
        },
      );
    }
    return this.loading;
  }

  private async readDisk(): Promise<Map<string, Map<string, StoredConfig>>> {
    const out = new Map<string, Map<string, StoredConfig>>();
    let raw: string;
    try {
      raw = await readFile(this.filePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") return out;
      throw error;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return out;
    for (const [guildId, plugins] of Object.entries(parsed as Record<string, unknown>)) {
      if (!plugins || typeof plugins !== "object" || Array.isArray(plugins)) continue;
      const guildMap = new Map<string, StoredConfig>();
      for (const [plugin, values] of Object.entries(plugins as Record<string, unknown>)) {
        if (values && typeof values === "object" && !Array.isArray(values)) {
          guildMap.set(plugin, structuredClone(values as StoredConfig));
        }
      }
      if (guildMap.size > 0) out.set(guildId, guildMap);
    }
    return out;
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.catch(() => undefined).then(fn);
    this.writeQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  private async flush(data: Map<string, Map<string, StoredConfig>>): Promise<void> {
    const obj: Record<string, Record<string, StoredConfig>> = {};
    for (const [guildId, plugins] of data) {
      const guildObj: Record<string, StoredConfig> = {};
      for (const [plugin, values] of plugins) guildObj[plugin] = values;
      obj[guildId] = guildObj;
    }
    const json = this.pretty ? `${JSON.stringify(obj, null, 2)}\n` : JSON.stringify(obj);
    await mkdir(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.${++this.tmpSeq}.tmp`;
    try {
      await writeFile(tmp, json, "utf8");
      await rename(tmp, this.filePath);
    } catch (error) {
      await unlink(tmp).catch(() => undefined);
      throw error;
    }
  }
}
