import type { AutocompleteInteraction, ChatInputCommandInteraction, Client, SlashCommandBuilder } from "discord.js";
import { CooldownTracker } from "../cooldowns";
import { type FrameworkDiagnostics } from "../diagnostics";
import { type PermissionOverrides } from "../permissions";
import { PluginRegistry } from "../registry";
import { ConfigService } from "../storage/configService";
import type { ComponentInteraction } from "../types";
import { type GateRuntime } from "./gates";
import { type FrameworkOptions, type ResolvedOptions } from "./options";
import { type GuildDataExport } from "./guildData";
/** One running instance: the plugins, their config, and the dispatch for commands, components and events. */
export declare class Framework implements GateRuntime {
    readonly options: ResolvedOptions;
    readonly registry: PluginRegistry;
    readonly config: ConfigService;
    readonly cooldowns: CooldownTracker;
    private listeners;
    private client;
    private attached;
    private readonly disabled;
    private readonly lifecycleFailures;
    constructor(options: FrameworkOptions);
    /** The builder for one of this framework's commands (for hosts that register through their own loader). */
    commandBuilder(name: string): SlashCommandBuilder;
    /** Registration payloads for every plugin command. */
    commandPayloads(): ReturnType<SlashCommandBuilder["toJSON"]>[];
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
    /**
     * Turn a plugin off for the whole bot, without a restart: its event
     * listeners come off, its commands and components answer with the
     * pluginDisabled message, then onDisable runs. Refused while an enabled
     * plugin depends on it. Returns false when it was already off.
     */
    disablePlugin(name: string): Promise<boolean>;
    /** Turn a plugin back on: listeners return if the framework is attached, then onEnable runs. Returns false when it was already on. */
    enablePlugin(name: string): Promise<boolean>;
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
    /**
     * Run the component a customId points at. Returns false for ids without this
     * framework's prefix. A known prefix with an unknown handler or an
     * unaccepted version gets the stale-component reply.
     */
    runComponent(interaction: ComponentInteraction): Promise<boolean>;
    /** runCommand with the framework's own error reply, for bots that let the framework answer failures. */
    handleCommand(interaction: ChatInputCommandInteraction): Promise<boolean>;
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
     * Run every plugin's onLoad, dependencies first. A plugin whose dependency
     * failed is skipped. Throws LifecycleError naming each plugin that failed or
     * was skipped.
     */
    load(): Promise<void>;
    ready(client: Client): Promise<void>;
    /** Remove every listener, then run every onUnload, dependents before the plugins they need. */
    unload(): Promise<void>;
    diagnostics(): FrameworkDiagnostics;
    commandsByCategory(): Record<string, import("../registry").CommandEntry[]>;
    private runTracked;
    private attachEvents;
    private detach;
    private onInteraction;
    private guarded;
    private answerFailures;
    /** Call the host's onError without letting a hook that throws (or rejects) stop the member's error reply. */
    private reportError;
    private saveConfig;
    private mustGet;
}
export declare function createFramework(options: FrameworkOptions): Framework;
