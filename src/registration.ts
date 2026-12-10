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
import { createHash } from "node:crypto";
import type { CommandDefinition } from "./types";
import { FrameworkError } from "./errors";

/** Discord's limit on chat-input commands per scope (global, or one guild). */
export const MAX_SLASH_COMMANDS = 100;
const SNOWFLAKE = /^\d{17,20}$/;

/** JSON with object keys sorted, so the same commands always give the same text. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return typeof value === "bigint" ? JSON.stringify(value.toString()) : (JSON.stringify(value) ?? "null");
}

/**
 * A short, stable fingerprint of a set of command payloads (sha256, hex). Store
 * it after registering and compare on the next start: when it is the same,
 * skip registerCommands and stay clear of Discord's registration rate limit.
 * Command order doesn't change it.
 */
export function commandPayloadHash(payloads: readonly unknown[]): string {
  const sorted = payloads.map(canonical).sort();
  return createHash("sha256").update(`[${sorted.join(",")}]`).digest("hex");
}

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
  if (typeof applicationId !== "string" || !SNOWFLAKE.test(applicationId)) throw new TypeError(`registerCommands: invalid application id ${String(applicationId)}`);
  if (target.scope === "guild" && (typeof target.guildId !== "string" || !SNOWFLAKE.test(target.guildId))) {
    throw new TypeError(`registerCommands: invalid guild id ${String(target.guildId)}`);
  }
  // Type 1 (or no type) is a slash command; user and message commands have limits of their own.
  const slash = payloads.filter((p) => p.type === undefined || Number(p.type) === 1).length;
  if (slash > MAX_SLASH_COMMANDS) {
    throw new FrameworkError("too_many_commands", `${slash} slash commands for one scope; Discord allows ${MAX_SLASH_COMMANDS}`);
  }
  const route = target.scope === "global" ? Routes.applicationCommands(applicationId) : Routes.applicationGuildCommands(applicationId, target.guildId);
  await rest.put(route, { body: payloads });
  return payloads.length;
}
