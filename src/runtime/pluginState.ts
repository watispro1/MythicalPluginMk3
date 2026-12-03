/**
 * What a plugin sees of a guild beyond its raw stored config: the host's
 * override hook applied on top of it, and whether the guild turned the plugin
 * off.
 */
import { checkPatch, type ResolvedConfig } from "../config/resolve";
import { field, type ConfigOf, type ConfigSchema } from "../config/schema";
import type { ConfigService } from "../storage/configService";
import type { Plugin } from "../types";
import { PLUGIN_NAME } from "../validate";
import type { ResolvedOptions } from "./options";

/** The store key per-guild plugin switches are saved under. Plugin names can't start with "_", so it never clashes. */
export const PLUGINS_STORE_KEY = "_plugins";

/** Per-guild switches: the plugins a guild turned off. */
export const pluginSwitchSchema = {
  disabled: field.list(field.string("plugin", { pattern: PLUGIN_NAME }), [], { max: 200 }),
};

export type PluginSwitches = ConfigOf<typeof pluginSwitchSchema>;

export interface StateRuntime {
  readonly options: ResolvedOptions;
  readonly config: ConfigService;
}

/** A guild's config for a plugin with the override hook applied. DMs get the defaults and skip the hook. */
export async function effectiveConfig(rt: StateRuntime, plugin: Plugin, guildId: string | null): Promise<ResolvedConfig<ConfigSchema>> {
  const schema = plugin.definition.config ?? {};
  const stored = await rt.config.get(guildId, plugin.name, schema);
  const hook = rt.options.overrideConfig;
  if (!hook || guildId === null) return stored;
  const patch = await hook({ guildId, plugin: plugin.name, values: stored.values });
  if (!patch) return stored;
  const checked = checkPatch(schema, patch);
  const issues = checked.issues.map((issue) => ({ path: issue.path, message: `override ignored: ${issue.message}` }));
  if (issues.length) rt.options.logger.warn(`overrideConfig returned values plugin ${plugin.name} can't use in guild ${guildId}; they were ignored.`, issues);
  return {
    values: Object.freeze({ ...stored.values, ...checked.values }),
    issues: [...stored.issues, ...issues],
  };
}

/** True when the guild turned the plugin off. Plugins with canDisable: false are never off. */
export async function disabledInGuild(rt: StateRuntime, plugin: Plugin, guildId: string | null): Promise<boolean> {
  if (guildId === null || plugin.definition.canDisable === false) return false;
  const switches = await rt.config.get(guildId, PLUGINS_STORE_KEY, pluginSwitchSchema);
  return switches.values.disabled.includes(plugin.name);
}
