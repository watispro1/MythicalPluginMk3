/**
 * Slash-command payloads built from plugin definitions, and the REST calls
 * that register them globally or in one guild.
 */
import {
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  InteractionContextType,
  Routes,
  SlashCommandBuilder,
  type RESTPostAPIApplicationCommandsJSONBody,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
  type RESTPostAPIContextMenuApplicationCommandsJSONBody,
} from "discord.js";
import { createHash } from "node:crypto";
import type { CommandDefinition, ContextMenuDefinition } from "./types";
import { FrameworkError } from "./errors";

/** Discord's limit on chat-input commands per scope (global, or one guild). */
export const MAX_SLASH_COMMANDS = 100;
/** Discord's limit on user context menu commands per scope. */
export const MAX_USER_CONTEXT_MENUS = 5;
/** Discord's limit on message context menu commands per scope. */
export const MAX_MESSAGE_CONTEXT_MENUS = 5;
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
  if (command.nameLocalizations) builder.setNameLocalizations(command.nameLocalizations);
  if (command.descriptionLocalizations) builder.setDescriptionLocalizations(command.descriptionLocalizations);
  if (command.guildOnly) builder.setContexts(InteractionContextType.Guild);
  if (command.defaultMemberPermissions !== undefined) {
    builder.setDefaultMemberPermissions(command.defaultMemberPermissions as bigint | string | number);
  }
  if (command.options) command.options(builder);
  for (const sub of command.subcommands ?? []) {
    builder.addSubcommand((s) => {
      s.setName(sub.name).setDescription(sub.description);
      if (sub.nameLocalizations) s.setNameLocalizations(sub.nameLocalizations);
      if (sub.descriptionLocalizations) s.setDescriptionLocalizations(sub.descriptionLocalizations);
      return sub.options ? sub.options(s) : s;
    });
  }
  for (const group of command.subcommandGroups ?? []) {
    builder.addSubcommandGroup((g) => {
      g.setName(group.name).setDescription(group.description);
      if (group.nameLocalizations) g.setNameLocalizations(group.nameLocalizations);
      if (group.descriptionLocalizations) g.setDescriptionLocalizations(group.descriptionLocalizations);
      for (const sub of group.subcommands) {
        g.addSubcommand((s) => {
          s.setName(sub.name).setDescription(sub.description);
          if (sub.nameLocalizations) s.setNameLocalizations(sub.nameLocalizations);
          if (sub.descriptionLocalizations) s.setDescriptionLocalizations(sub.descriptionLocalizations);
          return sub.options ? sub.options(s) : s;
        });
      }
      return g;
    });
  }
  return builder;
}

/** The builder for one user or message context menu command. */
export function buildContextMenu(menu: ContextMenuDefinition): ContextMenuCommandBuilder {
  const builder = new ContextMenuCommandBuilder()
    .setName(menu.name)
    .setType(menu.kind === "user" ? ApplicationCommandType.User : ApplicationCommandType.Message);
  if (menu.nameLocalizations) builder.setNameLocalizations(menu.nameLocalizations);
  if (menu.guildOnly) builder.setContexts(InteractionContextType.Guild);
  if (menu.defaultMemberPermissions !== undefined) {
    builder.setDefaultMemberPermissions(menu.defaultMemberPermissions as bigint | string | number);
  }
  return builder;
}

export function commandPayloads(commands: readonly CommandDefinition[]): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  return commands.map((c) => buildCommand(c).toJSON());
}

export function contextMenuPayloads(menus: readonly ContextMenuDefinition[]): RESTPostAPIContextMenuApplicationCommandsJSONBody[] {
  return menus.map((m) => buildContextMenu(m).toJSON());
}

export interface CommandDiff {
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly changed: readonly string[];
  readonly unchanged: readonly string[];
}

function payloadKey(payload: unknown): string {
  const p = payload as { name?: unknown; type?: unknown } | null;
  const type = p?.type === undefined ? 1 : Number(p.type);
  const name = typeof p?.name === "string" ? p.name : "";
  return type === 1 ? name : `${type === 2 ? "user" : type === 3 ? "message" : String(type)}:${name}`;
}

const SERVER_ONLY_FIELDS = new Set(["id", "application_id", "version", "guild_id", "default_permission", "handler"]);

/** Strips Discord server-assigned and default-valued fields so remote GET responses compare cleanly with local payloads. */
function normalizeCommandPayload(payload: unknown): unknown {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return payload;
  const src = payload as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(src)) {
    if (SERVER_ONLY_FIELDS.has(key)) continue;
    if (value === undefined) continue;
    if (key === "default_member_permissions" && value === null) continue;
    if (key === "dm_permission") continue;
    if (key === "nsfw" && value === false) continue;
    if (key === "options" && Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  if (out["type"] === undefined) out["type"] = 1;
  return out;
}

/**
 * Compares two sets of command payloads by (type, name) and canonical JSON so
 * a host can log what changed before calling registerCommands().
 */
export function diffCommands(previous: readonly unknown[], next: readonly unknown[]): CommandDiff {
  const prevMap = new Map<string, string>();
  for (const p of previous) prevMap.set(payloadKey(p), canonical(normalizeCommandPayload(p)));
  const nextMap = new Map<string, string>();
  for (const p of next) nextMap.set(payloadKey(p), canonical(normalizeCommandPayload(p)));

  const added: string[] = [];
  const changed: string[] = [];
  const unchanged: string[] = [];
  const removed: string[] = [];

  for (const [key, body] of nextMap) {
    const old = prevMap.get(key);
    if (old === undefined) added.push(key);
    else if (old !== body) changed.push(key);
    else unchanged.push(key);
  }
  for (const key of prevMap.keys()) {
    if (!nextMap.has(key)) removed.push(key);
  }
  return { added: added.sort(), removed: removed.sort(), changed: changed.sort(), unchanged: unchanged.sort() };
}

/** The REST surface registration needs; discord.js's REST fits. */
export interface CommandRest {
  put(route: `/${string}`, options: { body: unknown }): Promise<unknown>;
}

/** CommandRest extended with GET for fetching remote commands before diffing or deploying. */
export interface ReadableCommandRest extends CommandRest {
  get(route: `/${string}`): Promise<unknown>;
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
  payloads: readonly RESTPostAPIApplicationCommandsJSONBody[],
  target: RegistrationTarget,
): Promise<number> {
  if (typeof applicationId !== "string" || !SNOWFLAKE.test(applicationId)) throw new TypeError(`registerCommands: invalid application id ${String(applicationId)}`);
  if (target.scope === "guild" && (typeof target.guildId !== "string" || !SNOWFLAKE.test(target.guildId))) {
    throw new TypeError(`registerCommands: invalid guild id ${String(target.guildId)}`);
  }
  let slash = 0;
  let userMenus = 0;
  let messageMenus = 0;
  for (const p of payloads) {
    const type = p.type === undefined ? 1 : Number(p.type);
    if (type === 1) slash += 1;
    else if (type === 2) userMenus += 1;
    else if (type === 3) messageMenus += 1;
  }
  if (slash > MAX_SLASH_COMMANDS) {
    throw new FrameworkError("too_many_commands", `${slash} slash commands for one scope; Discord allows ${MAX_SLASH_COMMANDS}`);
  }
  if (userMenus > MAX_USER_CONTEXT_MENUS) {
    throw new FrameworkError("too_many_commands", `${userMenus} user context menu commands for one scope; Discord allows ${MAX_USER_CONTEXT_MENUS}`);
  }
  if (messageMenus > MAX_MESSAGE_CONTEXT_MENUS) {
    throw new FrameworkError("too_many_commands", `${messageMenus} message context menu commands for one scope; Discord allows ${MAX_MESSAGE_CONTEXT_MENUS}`);
  }
  const route = target.scope === "global" ? Routes.applicationCommands(applicationId) : Routes.applicationGuildCommands(applicationId, target.guildId);
  await rest.put(route, { body: payloads });
  return payloads.length;
}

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
export async function syncCommands(
  rest: CommandRest,
  applicationId: string,
  payloads: readonly RESTPostAPIApplicationCommandsJSONBody[],
  target: RegistrationTarget,
  options: SyncCommandsOptions = {},
): Promise<SyncCommandsResult> {
  const hash = commandPayloadHash(payloads);
  const diff = options.previousPayloads ? diffCommands(options.previousPayloads, payloads) : null;
  const unchangedByHash = !options.force && options.previousHash !== undefined && options.previousHash !== null && options.previousHash === hash;
  const unchangedByDiff = !options.force && diff !== null && diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0;
  if (unchangedByHash || unchangedByDiff) {
    return { registered: false, count: payloads.length, hash, diff };
  }
  const count = await registerCommands(rest, applicationId, payloads, target);
  return { registered: true, count, hash, diff };
}
