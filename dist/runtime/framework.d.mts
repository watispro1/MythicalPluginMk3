import type { AutocompleteInteraction, ChatInputCommandInteraction, Client, ContextMenuCommandBuilder, ContextMenuCommandInteraction, Message, RESTPostAPIChatInputApplicationCommandsJSONBody, RESTPostAPIContextMenuApplicationCommandsJSONBody, SlashCommandBuilder } from "discord.js";
import { CooldownTracker } from "../cooldowns.mjs";
import { type FrameworkDiagnostics } from "../diagnostics.mjs";
import { type PermissionOverrides } from "../permissions.mjs";
import type { PluginRegistry } from "../registry.mjs";
import { type EventKey, type PluginEventHandler } from "../events.mjs";
import { type ServiceKey } from "../services.mjs";
import { ConfigService } from "../storage/configService.mjs";
import type { ConfigSchema } from "../config/schema.mjs";
import type { ComponentInteraction, ContextMenuKind, FrameworkLogger } from "../types.mjs";
import type { GateRuntime } from "./gates.mjs";
import { type HotSwapResult, type PluginStatus } from "./host.mjs";
import { type FrameworkHealth } from "./health.mjs";
import { type FrameworkMetrics } from "./metrics.mjs";
import { type FrameworkOptions, type ResolvedOptions } from "./options.mjs";
import { type GuildDataExport } from "./guildData.mjs";
/** One running instance: the app's standalone handlers, the plugins, their config, and the dispatch for commands, components and events. */
export declare class Framework implements GateRuntime {
    readonly options: ResolvedOptions;
    readonly config: ConfigService;
    readonly cooldowns: CooldownTracker;
    private readonly host;
    private readonly metricsTracker;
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
    /** Emit a typed inter-plugin event to all active subscribers. Returns how many handlers ran. */
    emitEvent<T>(key: EventKey<T> | string, payload: T): Promise<number>;
    /** Subscribe to a typed inter-plugin event from host code. Returns an unsubscribe function. */
    onEvent<T>(key: EventKey<T> | string, handler: PluginEventHandler<T>): () => void;
    /** The logger a plugin's contexts get: the host logger scoped to the plugin. */
    pluginLogger(name: string): FrameworkLogger;
    /** Turn a plugin off for the whole bot without a restart; refused while an enabled plugin depends on it. */
    disablePlugin(name: string): Promise<boolean>;
    /** Turn a plugin back on and run onEnable. Returns false when it was already on. */
    enablePlugin(name: string): Promise<boolean>;
    /** Add a plugin at runtime. */
    loadPlugin(plugin: unknown): Promise<HotSwapResult>;
    /** Remove a plugin at runtime. Refused while another plugin depends on it. */
    unloadPlugin(name: string): Promise<HotSwapResult>;
    /** Hot reload: swap a plugin for a new version (same name) or restart it; dependents reload around it. */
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
    /** Run a slash command this framework owns. Returns false if unowned; rethrows handler errors after releasing cooldown. */
    runCommand(interaction: ChatInputCommandInteraction): Promise<boolean>;
    /** Run a user or message context menu command this framework owns. */
    runContextMenu(interaction: ContextMenuCommandInteraction): Promise<boolean>;
    /** Run the component a customId points at. Returns false for ids without this framework's prefix. */
    runComponent(interaction: ComponentInteraction): Promise<boolean>;
    /** runCommand with the framework's own error reply. */
    handleCommand(interaction: ChatInputCommandInteraction): Promise<boolean>;
    handleContextMenu(interaction: ContextMenuCommandInteraction): Promise<boolean>;
    handleComponent(interaction: ComponentInteraction): Promise<boolean>;
    /** Answer an autocomplete request for a plugin command (members below required level get no choices). */
    autocomplete(interaction: AutocompleteInteraction): Promise<boolean>;
    /** Run a text (prefix) command on a message. Returns false when the message is not one of this framework's commands. */
    runMessage(message: Message): Promise<boolean>;
    /** runMessage with the framework's own error reply. */
    handleMessage(message: Message): Promise<boolean>;
    /** Listen on a client: events of enabled plugins always, and interactions and/or text commands when asked. */
    attach(client: Client, options?: {
        interactions?: boolean;
        messages?: boolean;
    }): void;
    /** Run onLoad for every plugin not loaded yet, dependencies first; retries failed plugins and throws LifecycleError on failures. */
    load(): Promise<void>;
    /** Run onReady for every plugin that loaded (or every plugin, when load() wasn't used). */
    ready(client: Client): Promise<void>;
    /** Detach listeners, drain running handlers (up to drainTimeoutMs), run onUnload dependents-first, and release scoped resources. */
    unload(): Promise<void>;
    diagnostics(): FrameworkDiagnostics;
    /** Per-plugin status, listeners, running handlers and errors, plus an overall ok. See formatHealth() for a text version. */
    health(): FrameworkHealth;
    /** Per-handler invocation counts, error counts and latency stats. See formatMetrics() for a text version. */
    metrics(): FrameworkMetrics;
    /** Clear recorded invocation metrics. */
    resetMetrics(): void;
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
export declare function createFramework<S extends ConfigSchema = ConfigSchema>(options: FrameworkOptions<S>): Framework;
