import type { ChatInputCommandInteraction, ContextMenuCommandInteraction } from "discord.js";
import type { ConfigStore } from "../storage/types.mjs";
import type { CooldownStore } from "../cooldowns.mjs";
import type { LevelRules } from "../permissions.mjs";
import type { ServiceKey } from "../services.mjs";
import type { Branding, ComponentInteraction, FrameworkLogger, PremiumHooks } from "../types.mjs";
import type { AppDefinition } from "../app.mjs";
import type { ConfigSchema } from "../config/schema.mjs";
/** Every member-facing sentence the framework sends, so a fork can reword or translate them. */
export interface Messages {
    guildOnly(): string;
    missingLevel(required: number, current: number): string;
    /** Permission overrides couldn't be read, so the run was refused rather than guessed. */
    permissionsUnavailable(): string;
    premiumOnly(botName: string): string;
    cooldown(label: string, waitSeconds: number): string;
    notYours(label: string): string;
    staleComponent(): string;
    failed(errorId: string): string;
    /** The plugin is turned off: everywhere ("bot") or in this server ("guild"). */
    pluginDisabled(label: string, scope: "bot" | "guild"): string;
    /** The bot lacks one or more Discord permissions declared in botPermissions. */
    missingBotPermissions(permissions: readonly string[]): string;
}
export declare const DEFAULT_MESSAGES: Messages;
export type MiddlewareKind = "command" | "contextMenu" | "component";
export interface MiddlewareContext {
    readonly kind: MiddlewareKind;
    readonly plugin: string;
    /** "ping", "config channel set", "user:User Info", or "greet/again". */
    readonly path: string;
    readonly guildId: string | null;
    readonly userId: string;
    readonly level: number;
    readonly config: Readonly<Record<string, unknown>>;
    readonly branding: Branding;
    readonly log: FrameworkLogger;
    readonly interaction: ChatInputCommandInteraction | ContextMenuCommandInteraction | ComponentInteraction;
    readonly replyPrivately: (content: string) => Promise<boolean>;
    service<T = unknown>(key: ServiceKey<T> | string): T | undefined;
    requireService<T = unknown>(key: ServiceKey<T> | string): T;
}
/**
 * Wraps command, context-menu and component handlers after gates pass.
 * Call `await next()` to continue; return without calling it to stop the run.
 */
export type Middleware = (ctx: MiddlewareContext, next: () => Promise<void>) => Promise<void> | void;
export interface ConfigOverrideInput {
    readonly guildId: string;
    readonly plugin: string;
    /** The guild's stored config, already checked against the schema. */
    readonly values: Readonly<Record<string, unknown>>;
}
/**
 * Changes a guild's config as plugins see it, without saving anything: cap a
 * limit for guilds without Premium, or force a setting for one server. Return
 * the keys to replace, or nothing to leave the config as it is.
 */
export type ConfigOverrideHook = (input: ConfigOverrideInput) => Readonly<Record<string, unknown>> | null | undefined | void | Promise<Readonly<Record<string, unknown>> | null | undefined | void>;
export interface FrameworkOptions<S extends ConfigSchema = ConfigSchema> {
    readonly branding: Branding;
    /** Where per-guild plugin config and permission overrides are kept. */
    readonly store: ConfigStore;
    /** Plugins to run, or leave out to run only the app's standalone handlers. */
    readonly plugins?: readonly unknown[];
    /** Standalone commands, context menus, components, events and config, without a plugin wrapper. */
    readonly app?: AppDefinition<S>;
    /** First part of every customId this framework makes and routes. Default: the bot name, lowercased, letters and digits only. */
    readonly customIdPrefix?: string;
    readonly configCacheTtlMs?: number;
    /**
     * What to do when a plugin's config can't be read during an interaction:
     * "defaults" runs the plugin with default config and logs a warning; "throw"
     * (the default) fails the interaction. Permission overrides never fall back:
     * when they can't be read the run is refused with `permissionsUnavailable`.
     */
    readonly onConfigReadError?: "throw" | "defaults";
    /** Cooldown for commands and components that don't set one. Default 0 (none). */
    readonly defaultCooldownMs?: number;
    readonly levelRules?: LevelRules;
    /** User ids that always have the developer level. */
    readonly botOwnerIds?: readonly string[];
    readonly premium?: PremiumHooks;
    /**
     * Called on every guild config read. What it returns is checked against the
     * plugin's schema; keys that don't fit are dropped and listed in configIssues.
     */
    readonly overrideConfig?: ConfigOverrideHook;
    /** Plugins that start turned off; enablePlugin() turns them on. */
    readonly disabledPlugins?: readonly string[];
    /** Command names the host bot registers itself, so a plugin can't take one by mistake. */
    readonly reservedCommands?: readonly string[];
    readonly messages?: Partial<Messages>;
    readonly logger?: FrameworkLogger;
    /** Called after an unhandled error, when the framework itself answers the interaction. */
    readonly onError?: (error: unknown, info: {
        errorId: string;
        where: string;
    }) => void;
    /** Makes error ids; injectable for tests. */
    readonly newErrorId?: () => string;
    /**
     * How long unload(), unloadPlugin() and reloadPlugin() wait for a plugin's
     * running event handlers, listeners and timers to finish before its
     * onUnload runs. Default 10 seconds.
     */
    readonly drainTimeoutMs?: number;
    /** Onion middleware wrapping commands, context menus and components after gates pass. */
    readonly middleware?: readonly Middleware[];
    /** Injectable clock in milliseconds since the epoch; default Date.now(). */
    readonly now?: () => number;
    /** Custom cooldown backend (e.g. RedisCooldownStore); defaults to an in-memory CooldownTracker. */
    readonly cooldownStore?: CooldownStore;
}
export interface ResolvedOptions {
    readonly branding: Branding;
    readonly store: ConfigStore;
    readonly customIdPrefix: string;
    readonly configCacheTtlMs: number;
    readonly onConfigReadError: "throw" | "defaults";
    readonly defaultCooldownMs: number;
    readonly levelRules: LevelRules;
    readonly botOwnerIds: readonly string[];
    readonly premium: PremiumHooks | null;
    readonly overrideConfig: ConfigOverrideHook | null;
    readonly disabledPlugins: readonly string[];
    readonly reservedCommands: readonly string[];
    readonly messages: Messages;
    readonly logger: FrameworkLogger;
    readonly onError: ((error: unknown, info: {
        errorId: string;
        where: string;
    }) => void) | null;
    readonly newErrorId: () => string;
    readonly drainTimeoutMs: number;
    readonly middleware: readonly Middleware[];
    readonly now: () => number;
    readonly cooldownStore: CooldownStore | null;
}
export declare function prefixFromName(name: string): string;
/** Checks options and fills defaults. Throws one DefinitionError listing every bad option. */
export declare function resolveOptions(options: FrameworkOptions): ResolvedOptions;
