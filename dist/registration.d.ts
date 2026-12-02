/**
 * Slash-command payloads built from plugin definitions, and the REST calls
 * that register them globally or in one guild.
 */
import { SlashCommandBuilder, type RESTPostAPIChatInputApplicationCommandsJSONBody } from "discord.js";
import type { CommandDefinition } from "./types";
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
