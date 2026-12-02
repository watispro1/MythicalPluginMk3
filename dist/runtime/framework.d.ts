import type { AutocompleteInteraction, ChatInputCommandInteraction, Client, SlashCommandBuilder } from "discord.js";
import { CooldownTracker } from "../cooldowns";
import { type PermissionOverrides } from "../permissions";
import { PluginRegistry } from "../registry";
import { ConfigService } from "../storage/configService";
import type { ComponentInteraction } from "../types";
import { type GateRuntime } from "./gates";
import { type FrameworkOptions, type ResolvedOptions } from "./options";
/** One running instance: the plugins, their config, and the dispatch for commands, components and events. */
export declare class Framework implements GateRuntime {
    readonly options: ResolvedOptions;
    readonly registry: PluginRegistry;
    readonly config: ConfigService;
    readonly cooldowns: CooldownTracker;
    private listeners;
    private client;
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
    pluginConfig(plugin: string, guildId: string | null): Promise<Readonly<Record<string, unknown>>>;
    setPluginConfig(plugin: string, guildId: string, patch: Readonly<Record<string, unknown>>): Promise<Readonly<Record<string, unknown>>>;
    permissionOverrides(guildId: string): Promise<PermissionOverrides>;
    setPermissionOverrides(guildId: string, patch: Partial<PermissionOverrides>): Promise<PermissionOverrides>;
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
    /** Listen on a client: plugin events always, and interactions too unless the host routes them itself. */
    attach(client: Client, options?: {
        interactions?: boolean;
    }): void;
    /** Run every plugin's onLoad. Throws LifecycleError naming each plugin that failed. */
    load(): Promise<void>;
    ready(client: Client): Promise<void>;
    /** Remove listeners, then run every onUnload. */
    unload(): Promise<void>;
    private onInteraction;
    private guarded;
    private answerFailures;
    private premiumAccess;
    private baseContext;
    private lifecycleContext;
    private eventContext;
    private lifecycle;
    private mustGet;
}
export declare function createFramework(options: FrameworkOptions): Framework;
