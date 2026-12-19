import type { AutocompleteInteraction, ChatInputCommandInteraction, Client, ContextMenuCommandBuilder, ContextMenuCommandInteraction, RESTPostAPIChatInputApplicationCommandsJSONBody, RESTPostAPIContextMenuApplicationCommandsJSONBody, SlashCommandBuilder } from "discord.js";
import { CooldownTracker } from "../cooldowns.mjs";
import { type FrameworkDiagnostics } from "../diagnostics.mjs";
import { type PermissionOverrides } from "../permissions.mjs";
import type { PluginRegistry } from "../registry.mjs";
import { type ServiceKey } from "../services.mjs";
import { ConfigService } from "../storage/configService.mjs";
import type { ComponentInteraction, ContextMenuKind, FrameworkLogger } from "../types.mjs";
import type { GateRuntime } from "./gates.mjs";
import { type HotSwapResult, type PluginStatus } from "./host.mjs";
import { type FrameworkHealth } from "./health.mjs";
import { type FrameworkOptions, type ResolvedOptions } from "./options.mjs";
import { type GuildDataExport } from "./guildData.mjs";
/** One running instance: the plugins, their config, and the dispatch for commands, components and events. */
export declare class Framework implements GateRuntime {
    readonly options: ResolvedOptions;
    readonly config: ConfigService;
    readonly cooldowns: CooldownTracker;
    private readonly host;
    private readonly loggers;
    constructor(options: FrameworkOptions);
    /** The current plugins and their commands and components. A new registry replaces it when plugins are loaded, unloaded or reloaded at runtime. */
    get registry(): PluginRegistry;
    /** The builder for one of this framework's commands (for hosts that register through their own loader). */
    commandBuilder(name: string): SlashCommandBuilder;
    /** The builder for one of this framework's user or message context menus. */
    contextMenuBuilder(kind: ContextMenuKind, name: string): ContextMenuCommandBuilder;
    /** Registration payloads for every plugin slash command. */
    commandPayloads(): RESTPostAPIChatInputApplicationCommandsJSONBody[];
    /** Registration payloads for every plugin user or message context menu command. */
    contextMenuPayloads(): RESTPostAPIContextMenuApplicationCommandsJSONBody[];
    /** Registration payloads for every plugin slash command and context menu combined. */
    allCommandPayloads(): (RESTPostAPIChatInputApplicationCommandsJSONBody | RESTPostAPIContextMenuApplicationCommandsJSONBody)[];
    /** The lowest level any part of a command needs, before guild overrides. For help pages that list what a member can run. */
    declaredLevel(name: string): number;
    /** A member's level from Discord permissions alone (no overrides, not the guild owner). */
    levelFromPermissions(permissions: bigint | null): number;
    ownsCustomId(customId: string): boolean;
    /** A customId for a plugin's component at its current version. Throws for an unknown component. */
    customId(plugin: string, handler: string, ...args: string[]): string;
    /** A guild's config for a plugin as its handlers see it (overrideConfig applied). */
    pluginConfig(plugin: string, guildId: string | null): Promise<Readonly<Record<string, unknown>>>;
    /** Save part of a guild's config and run the plugin's onConfigChange. Returns what was saved, before overrideConfig. */
    setPluginConfig(plugin: string, guildId: string, patch: Readonly<Record<string, unknown>>): Promise<Readonly<Record<string, unknown>>>;
    isPluginEnabled(name: string): boolean;
    /** A plugin's lifecycle status: registered, loaded, failed or unloaded. */
    pluginStatus(name: string): PluginStatus;
    /** Read a service exposed by a loaded plugin via provides(), or undefined when unavailable. */
    service<T = unknown>(key: ServiceKey<T> | string): T | undefined;
    /** Like service(), but throws FrameworkError("service_unavailable") when the service is not available. */
    requireService<T = unknown>(key: ServiceKey<T> | string): T;
    /** The logger a plugin's contexts get: the host logger scoped to the plugin. */
    pluginLogger(name: string): FrameworkLogger;
    /**
     * Turn a plugin off for the whole bot, without a restart: its event
     * listeners come off, its commands and components answer with the
     * pluginDisabled message, then onDisable runs. Refused while an enabled
     * plugin depends on it. Returns false when it was already off.
     */
    disablePlugin(name: string): Promise<boolean>;
    /** Turn a plugin back on: listeners return if the framework is attached, then onEnable runs. Returns false when it was already on. */
    enablePlugin(name: string): Promise<boolean>;
    /** Add a plugin at runtime: checked against the others, then onLoad/onReady as the framework already ran them, and its listeners go on. */
    loadPlugin(plugin: unknown): Promise<HotSwapResult>;
    /** Remove a plugin at runtime: listeners off, handlers drained, onUnload, scoped resources released. Refused while another plugin needs it. */
    unloadPlugin(name: string): Promise<HotSwapResult>;
    /**
     * Hot reload: swap a plugin for a new version (same name), or restart it.
     * Its dependents go down first and come back after it. A broken replacement
     * throws DefinitionError before anything is torn down.
     */
    reloadPlugin(name: string, replacement?: unknown): Promise<HotSwapResult>;
    /** Resolves when no plugin event handler, scoped listener or timer is running (or after `timeoutMs`). True when idle. */
    idle(timeoutMs?: number): Promise<boolean>;
    /** Whether a plugin is on in a guild: on bot-wide and not turned off there. */
    pluginEnabledIn(plugin: string, guildId: string | null): Promise<boolean>;
    /** The plugins a guild turned off. */
    disabledPluginsIn(guildId: string): Promise<readonly string[]>;
    /** Turn a plugin off or back on in one guild. Throws for a plugin with canDisable: false. */
    setPluginEnabledIn(plugin: string, guildId: string, enabled: boolean): Promise<readonly string[]>;
    permissionOverrides(guildId: string): Promise<PermissionOverrides>;
    setPermissionOverrides(guildId: string, patch: Partial<PermissionOverrides>): Promise<PermissionOverrides>;
    /** Everything stored for a guild (plugin configs, permission overrides, plugin switches), as saved. */
    exportGuildData(guildId: string): Promise<GuildDataExport>;
    /**
     * Run a slash command this framework owns. Returns false when it doesn't own
     * the command. Handler errors are rethrown (after the cooldown is given back)
     * so a host with its own error reporting can handle them.
     */
    runCommand(interaction: ChatInputCommandInteraction): Promise<boolean>;
    /** Run a user or message context menu command this framework owns. */
    runContextMenu(interaction: ContextMenuCommandInteraction): Promise<boolean>;
    /**
     * Run the component a customId points at. Returns false for ids without this
     * framework's prefix. A known prefix with an unknown handler or an
     * unaccepted version gets the stale-component reply.
     */
    runComponent(interaction: ComponentInteraction): Promise<boolean>;
    /** runCommand with the framework's own error reply, for bots that let the framework answer failures. */
    handleCommand(interaction: ChatInputCommandInteraction): Promise<boolean>;
    handleContextMenu(interaction: ContextMenuCommandInteraction): Promise<boolean>;
    handleComponent(interaction: ComponentInteraction): Promise<boolean>;
    /**
     * Answer an autocomplete request for a plugin command. Members below the
     * command's level (overrides included) get no choices, since Discord
     * doesn't know about framework levels and the choices may be restricted.
     */
    autocomplete(interaction: AutocompleteInteraction): Promise<boolean>;
    /** Listen on a client: events of enabled plugins always, and interactions too unless the host routes them itself. */
    attach(client: Client, options?: {
        interactions?: boolean;
    }): void;
    /**
     * Run onLoad for every plugin not loaded yet, dependencies first. A plugin
     * whose dependency failed is skipped. Calling it again retries the plugins
     * that failed and never runs onLoad twice for one that loaded. Throws
     * LifecycleError naming each plugin that failed or was skipped; a failed
     * plugin's listeners stay off until it loads.
     */
    load(): Promise<void>;
    /** Run onReady for every plugin that loaded (or every plugin, when load() wasn't used). */
    ready(client: Client): Promise<void>;
    /**
     * Remove every listener, let running handlers finish (up to drainTimeoutMs),
     * then run onUnload, dependents before the plugins they need, and release
     * what each plugin registered through its context. A plugin whose onLoad
     * failed gets no onUnload, and unload() twice runs it once.
     */
    unload(): Promise<void>;
    diagnostics(): FrameworkDiagnostics;
    /** Per-plugin status, listeners, running handlers and errors, plus an overall ok. See formatHealth() for a text version. */
    health(): FrameworkHealth;
    commandsByCategory(): Record<string, import("../registry.mjs").CommandEntry[]>;
    /** What the contexts and the plugin host call back into. */
    private rt;
    private runtime;
    private disp;
    private dispatcher;
    private report;
    private onInteraction;
    private saveConfig;
    private mustGet;
}
export declare function createFramework(options: FrameworkOptions): Framework;
