import { FRAMEWORK_NAME, FRAMEWORK_VERSION } from "../meta";
import { PERMISSIONS_STORE_KEY } from "../permissions";
import type { PluginRegistry } from "../registry";
import type { ConfigService } from "../storage/configService";
import { assertStoreKey, type StoredConfig } from "../storage/types";
import { PLUGINS_STORE_KEY } from "./pluginState";

/** Everything the framework stored for one guild, as saved (not merged with defaults). */
export interface GuildDataExport {
  readonly guildId: string;
  /** ISO 8601 time the export was made. */
  readonly exportedAt: string;
  readonly framework: { readonly name: string; readonly version: string };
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
export async function exportGuildData(
  runtime: { readonly registry: PluginRegistry; readonly config: ConfigService },
  guildId: string,
  now: () => number = Date.now,
): Promise<GuildDataExport> {
  assertStoreKey(guildId);
  const plugins: Record<string, StoredConfig> = {};
  const names = runtime.registry.plugins.map((p) => p.name);
  const loaded = await Promise.all(names.map((name) => runtime.config.stored(guildId, name)));
  names.forEach((name, i) => {
    const stored = loaded[i];
    if (stored) plugins[name] = stored;
  });
  const [permissions, pluginSwitches] = await Promise.all([
    runtime.config.stored(guildId, PERMISSIONS_STORE_KEY),
    runtime.config.stored(guildId, PLUGINS_STORE_KEY),
  ]);
  return {
    guildId,
    exportedAt: new Date(now()).toISOString(),
    framework: { name: FRAMEWORK_NAME, version: FRAMEWORK_VERSION },
    plugins,
    permissions,
    pluginSwitches,
  };
}
