import type { PluginRegistry } from "../registry.mjs";
import type { ConfigService } from "../storage/configService.mjs";
import { type StoredConfig } from "../storage/types.mjs";
/** Everything the framework stored for one guild, as saved (not merged with defaults). */
export interface GuildDataExport {
    readonly guildId: string;
    /** ISO 8601 time the export was made. */
    readonly exportedAt: string;
    readonly framework: {
        readonly name: string;
        readonly version: string;
    };
    /** Each plugin's saved config, keyed by plugin name. Plugins that never saved anything are left out. */
    readonly plugins: Readonly<Record<string, StoredConfig>>;
    /** Saved permission overrides, or null when the guild has none. */
    readonly permissions: StoredConfig | null;
    /** Saved per-guild plugin switches, or null when the guild has none. */
    readonly pluginSwitches: StoredConfig | null;
}
/**
 * Collect a guild's stored data: every registered plugin's config, its
 * permission overrides and its plugin switches. For data requests from server
 * owners and for backups before a purge. Throws for an id that isn't a Discord id.
 */
export declare function exportGuildData(runtime: {
    readonly registry: PluginRegistry;
    readonly config: ConfigService;
}, guildId: string, now?: () => number): Promise<GuildDataExport>;
