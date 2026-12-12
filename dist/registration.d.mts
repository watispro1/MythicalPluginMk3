/**
 * Slash-command payloads built from plugin definitions, and the REST calls
 * that register them globally or in one guild.
 */
import { SlashCommandBuilder, type RESTPostAPIChatInputApplicationCommandsJSONBody } from "discord.js";
import type { CommandDefinition } from "./types.mjs";
/** Discord's limit on chat-input commands per scope (global, or one guild). */
export declare const MAX_SLASH_COMMANDS = 100;
/**
 * A short, stable fingerprint of a set of command payloads (sha256, hex). Store
 * it after registering and compare on the next start: when it is the same,
 * skip registerCommands and stay clear of Discord's registration rate limit.
 * Command order doesn't change it.
 */
export declare function commandPayloadHash(payloads: readonly unknown[]): string;
/** The builder for one command definition. Hosts that keep their own loader can register this directly. */
export declare function buildCommand(command: CommandDefinition): SlashCommandBuilder;
export declare function commandPayloads(commands: readonly CommandDefinition[]): RESTPostAPIChatInputApplicationCommandsJSONBody[];
/** The REST surface registration needs; discord.js's REST fits. */
export interface CommandRest {
    put(route: `/${string}`, options: {
        body: unknown;
    }): Promise<unknown>;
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
export declare function registerCommands(rest: CommandRest, applicationId: string, payloads: readonly RESTPostAPIChatInputApplicationCommandsJSONBody[], target: RegistrationTarget): Promise<number>;
