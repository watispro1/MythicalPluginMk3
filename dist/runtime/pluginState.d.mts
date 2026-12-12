/**
 * What a plugin sees of a guild beyond its raw stored config: the host's
 * override hook applied on top of it, and whether the guild turned the plugin
 * off.
 */
import { type ResolvedConfig } from "../config/resolve.mjs";
import { type ConfigOf, type ConfigSchema } from "../config/schema.mjs";
import type { ConfigService } from "../storage/configService.mjs";
import type { Plugin } from "../types.mjs";
import type { ResolvedOptions } from "./options.mjs";
/** The store key per-guild plugin switches are saved under. Plugin names can't start with "_", so it never clashes. */
export declare const PLUGINS_STORE_KEY = "_plugins";
/** Per-guild switches: the plugins a guild turned off. */
export declare const pluginSwitchSchema: {
    disabled: import("../index.mjs").Field<readonly string[]>;
};
export type PluginSwitches = ConfigOf<typeof pluginSwitchSchema>;
export interface StateRuntime {
    readonly options: ResolvedOptions;
    readonly config: ConfigService;
}
/** A guild's config for a plugin with the override hook applied. DMs get the defaults and skip the hook. */
export declare function effectiveConfig(rt: StateRuntime, plugin: Plugin, guildId: string | null): Promise<ResolvedConfig<ConfigSchema>>;
/** True when the guild turned the plugin off. Plugins with canDisable: false are never off. */
export declare function disabledInGuild(rt: StateRuntime, plugin: Plugin, guildId: string | null): Promise<boolean>;
