/**
 * Slash-command payloads built from plugin definitions, and the REST calls
 * that register them globally or in one guild.
 */
import {
  InteractionContextType,
  Routes,
  SlashCommandBuilder,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from "discord.js";
import type { CommandDefinition } from "./types";

/** The builder for one command definition. Hosts that keep their own loader can register this directly. */
export function buildCommand(command: CommandDefinition): SlashCommandBuilder {
  const builder = new SlashCommandBuilder().setName(command.name).setDescription(command.description);
  if (command.guildOnly) builder.setContexts(InteractionContextType.Guild);
  if (command.defaultMemberPermissions !== undefined) {
    builder.setDefaultMemberPermissions(command.defaultMemberPermissions as bigint | string | number);
  }
  if (command.options) command.options(builder);
  for (const sub of command.subcommands ?? []) {
    builder.addSubcommand((s) => {
      s.setName(sub.name).setDescription(sub.description);
      return sub.options ? sub.options(s) : s;
    });
  }
  return builder;
}

export function commandPayloads(commands: readonly CommandDefinition[]): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  return commands.map((c) => buildCommand(c).toJSON());
}

/** The REST surface registration needs; discord.js's REST fits. */
export interface CommandRest {
  put(route: `/${string}`, options: { body: unknown }): Promise<unknown>;
}

export type RegistrationTarget = { readonly scope: "global" } | { readonly scope: "guild"; readonly guildId: string };

/**
 * Replace the application's commands in one scope with `payloads`. Discord
 * shows a command twice when it is registered both globally and in a guild,
 * so register each command in one scope only.
 */
export async function registerCommands(
  rest: CommandRest,
  applicationId: string,
  payloads: readonly RESTPostAPIChatInputApplicationCommandsJSONBody[],
  target: RegistrationTarget,
): Promise<number> {
  const route = target.scope === "global" ? Routes.applicationCommands(applicationId) : Routes.applicationGuildCommands(applicationId, target.guildId);
  await rest.put(route, { body: payloads });
  return payloads.length;
}
