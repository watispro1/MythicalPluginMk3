/**
 * Slash-command payloads built from plugin definitions, and the REST calls
 * that register them globally or in one guild.
 */
import { ContextMenuCommandBuilder, SlashCommandBuilder, type RESTPostAPIApplicationCommandsJSONBody, type RESTPostAPIChatInputApplicationCommandsJSONBody, type RESTPostAPIContextMenuApplicationCommandsJSONBody } from "discord.js";
import type { CommandDefinition, ContextMenuDefinition } from "./types.mjs";
/** Discord's limit on chat-input commands per scope (global, or one guild). */
export declare const MAX_SLASH_COMMANDS = 100;
/** Discord's limit on user context menu commands per scope. */
export declare const MAX_USER_CONTEXT_MENUS = 5;
/** Discord's limit on message context menu commands per scope. */
export declare const MAX_MESSAGE_CONTEXT_MENUS = 5;
/**
 * A short, stable fingerprint of a set of command payloads (sha256, hex). Store
 * it after registering and compare on the next start: when it is the same,
 * skip registerCommands and stay clear of Discord's registration rate limit.
 * Command order doesn't change it.
 */
export declare function commandPayloadHash(payloads: readonly unknown[]): string;
/** The builder for one command definition. Hosts that keep their own loader can register this directly. */
export declare function buildCommand(command: CommandDefinition): SlashCommandBuilder;
/** The builder for one user or message context menu command. */
export declare function buildContextMenu(menu: ContextMenuDefinition): ContextMenuCommandBuilder;
export declare function commandPayloads(commands: readonly CommandDefinition[]): RESTPostAPIChatInputApplicationCommandsJSONBody[];
export declare function contextMenuPayloads(menus: readonly ContextMenuDefinition[]): RESTPostAPIContextMenuApplicationCommandsJSONBody[];
export interface CommandDiff {
    readonly added: readonly string[];
    readonly removed: readonly string[];
    readonly changed: readonly string[];
    readonly unchanged: readonly string[];
}
/**
 * Compares two sets of command payloads by (type, name) and canonical JSON so
 * a host can log what changed before calling registerCommands().
 */
export declare function diffCommands(previous: readonly unknown[], next: readonly unknown[]): CommandDiff;
/** The REST surface registration needs; discord.js's REST fits. */
export interface CommandRest {
    put(route: `/${string}`, options: {
        body: unknown;
    }): Promise<unknown>;
}
/** CommandRest extended with GET for fetching remote commands before diffing or deploying. */
export interface ReadableCommandRest extends CommandRest {
    get(route: `/${string}`): Promise<unknown>;
}
export type RegistrationTarget = {
    readonly scope: "global";
} | {
    readonly scope: "guild";
    readonly guildId: string;
};
/**
 * Replace the application's commands in one scope with `payloads`. Discord
 * shows a command twice when it is registered both globally and in a guild,
 * so register each command in one scope only.
 */
export declare function registerCommands(rest: CommandRest, applicationId: string, payloads: readonly RESTPostAPIApplicationCommandsJSONBody[], target: RegistrationTarget): Promise<number>;
export interface SyncCommandsOptions {
    /** Hash from a previous syncCommands() call; skips Discord REST when unchanged. */
    readonly previousHash?: string | null;
    /** Previous payloads to compute a detailed CommandDiff against. */
    readonly previousPayloads?: readonly unknown[];
    /** Force registration even when previousHash matches. */
    readonly force?: boolean;
}
export interface SyncCommandsResult {
    readonly registered: boolean;
    readonly count: number;
    readonly hash: string;
    readonly diff: CommandDiff | null;
}
/**
 * Smart command registration: hashes `payloads`, optionally computes a diff
 * against `previousPayloads`, and skips the Discord REST PUT when nothing
 * changed (avoiding Discord's command registration rate limits).
 */
export declare function syncCommands(rest: CommandRest, applicationId: string, payloads: readonly RESTPostAPIApplicationCommandsJSONBody[], target: RegistrationTarget, options?: SyncCommandsOptions): Promise<SyncCommandsResult>;
