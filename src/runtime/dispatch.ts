/**
 * Dispatch for slash commands, text (prefix) commands, context menus, components
 * and autocomplete, plus the middleware chain that wraps handlers after gates pass.
 */
import {
  ApplicationCommandType,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type ContextMenuCommandInteraction,
  type Message,
} from "discord.js";
import { parseCustomId } from "../customId";
import { defaultsOf } from "../config/schema";
import { parseMessageArgs } from "../messageArgs";
import { resolveEntry, type PluginRegistry, type ResolvedMessageCommand } from "../registry";
import { safeReply } from "../reply";
import type { CommandContext, ComponentContext, ComponentInteraction, ContextMenuContext, ContextMenuKind, MessageCommandContext, Plugin } from "../types";
import { baseContext, interactionContext, type ContextRuntime } from "./contexts";
import { answerFailures } from "./failures";
import { messageTarget, type MessageTarget } from "./messageTarget";
import { levelAllows, passGates, readOrDefault, type GatePass, type GateRuntime } from "./gates";
import type { MetricsTracker } from "./metrics";
import type { Middleware, MiddlewareContext, MiddlewareKind } from "./options";
import { disabledInGuild, effectiveConfig } from "./pluginState";

export interface DispatchRuntime extends GateRuntime, ContextRuntime {
  readonly registry: PluginRegistry;
  readonly metrics: MetricsTracker;
  ownsCustomId(customId: string): boolean;
  reportError(plugin: Plugin, error: unknown, where: string): void;
}

async function runChain(middleware: readonly Middleware[], ctx: MiddlewareContext, handler: () => Promise<void>): Promise<void> {
  if (!middleware.length) return handler();
  let index = -1;
  const step = async (i: number): Promise<void> => {
    if (i <= index) throw new Error("middleware called next() more than once");
    index = i;
    const fn = middleware[i];
    if (!fn) return handler();
    await fn(ctx, () => step(i + 1));
  };
  await step(0);
}

async function guarded(
  rt: DispatchRuntime,
  kind: MiddlewareKind,
  plugin: Plugin,
  path: string,
  where: string,
  pass: GatePass,
  run: () => Promise<void>,
): Promise<void> {
  const start = performance.now();
  let failed = false;
  try {
    await run();
  } catch (error) {
    failed = true;
    pass.release();
    rt.reportError(plugin, error, where);
    throw error;
  } finally {
    rt.metrics.record(kind, plugin.name, path, performance.now() - start, failed);
  }
}

export async function dispatchCommand(rt: DispatchRuntime, interaction: ChatInputCommandInteraction): Promise<boolean> {
  const group = typeof interaction.options.getSubcommandGroup === "function" ? interaction.options.getSubcommandGroup(false) : null;
  const sub = interaction.options.getSubcommand(false);
  const resolved = rt.registry.resolve(interaction.commandName, sub, group);
  if (!resolved) return false;
  const { command, group: grp, subcommand } = resolved;
  const botPermissions = [...(command.botPermissions ?? []), ...(grp?.botPermissions ?? []), ...(subcommand?.botPermissions ?? [])];
  const pass = await passGates(rt, {
    interaction,
    plugin: resolved.plugin,
    path: resolved.path,
    label: `/${resolved.path}`,
    level: subcommand?.level ?? grp?.level ?? command.level,
    cooldown: subcommand?.cooldown ?? grp?.cooldown ?? command.cooldown,
    premiumOnly: subcommand?.premiumOnly ?? grp?.premiumOnly ?? command.premiumOnly,
    guildOnly: command.guildOnly,
    botPermissions: botPermissions.length ? botPermissions : undefined,
  });
  if (!pass) return true;
  const base = interactionContext(rt, resolved.plugin, interaction, pass);
  const ctx: CommandContext = { ...base, interaction, commandPath: resolved.path };
  const run = subcommand ? subcommand.run.bind(subcommand) : command.run?.bind(command);
  const mwCtx: MiddlewareContext = {
    kind: "command",
    plugin: resolved.plugin.name,
    path: resolved.path,
    guildId: interaction.guildId,
    userId: interaction.user.id,
    level: pass.level,
    interaction,
    replyPrivately: base.replyPrivately,
  };
  await guarded(rt, "command", resolved.plugin, resolved.path, `command /${resolved.path}`, pass, () =>
    runChain(rt.options.middleware, mwCtx, () => (run ? run(ctx) : Promise.resolve())),
  );
  return true;
}

/** The first prefix that matches, longest first so "!!" wins over "!". */
function matchPrefix(prefixes: readonly string[], content: string): string | null {
  let best: string | null = null;
  for (const prefix of prefixes) {
    if (content.startsWith(prefix) && (best === null || prefix.length > best.length)) best = prefix;
  }
  return best;
}

async function runMessageCommand(
  rt: DispatchRuntime,
  message: Message,
  target: MessageTarget,
  lookup: ResolvedMessageCommand,
  prefix: string,
  rawArgs: string,
): Promise<void> {
  const { command, plugin, path } = lookup;
  const label = `${prefix}${command.name}`;
  const pass = await passGates(rt, {
    interaction: target,
    plugin,
    path,
    label,
    level: command.level,
    cooldown: command.cooldown,
    premiumOnly: command.premiumOnly,
    guildOnly: command.guildOnly,
    botPermissions: command.botPermissions,
  });
  if (!pass) return;
  const base = baseContext(rt, plugin, { guildId: target.guildId, userId: target.user.id }, pass, (content) => safeReply(target, content));
  const { args } = parseMessageArgs(rawArgs);
  const ctx: MessageCommandContext = {
    ...base,
    message,
    commandName: command.name,
    matchedName: lookup.matchedName,
    prefix,
    args,
    rawArgs,
  };
  const mwCtx: MiddlewareContext = {
    kind: "messageCommand",
    plugin: plugin.name,
    path,
    guildId: target.guildId,
    userId: target.user.id,
    level: pass.level,
    message,
    replyPrivately: base.replyPrivately,
  };
  await guarded(rt, "messageCommand", plugin, path, `messageCommand ${label}`, pass, () => runChain(rt.options.middleware, mwCtx, () => command.run(ctx)));
}

interface MessageMatch {
  readonly prefix: string;
  readonly lookup: ResolvedMessageCommand;
  readonly rawArgs: string;
}

/** Finds the prefix, command (or alias) and argument text, or null when the message is not a command. */
function matchMessage(rt: DispatchRuntime, message: Message): MessageMatch | null {
  if (typeof message !== "object" || message === null || message.author?.bot) return null;
  const content = typeof message.content === "string" ? message.content : "";
  const prefix = matchPrefix(rt.options.prefixes, content);
  if (!prefix) return null;
  const after = content.slice(prefix.length);
  const space = after.search(/\s/);
  const typed = space < 0 ? after : after.slice(0, space);
  if (!typed) return null;
  const lookup = rt.registry.resolveMessageCommand(typed);
  if (!lookup) return null;
  return { prefix, lookup, rawArgs: space < 0 ? "" : after.slice(space + 1).trim() };
}

/** Run a text (prefix) command on a message. Returns false when it is not one of this framework's commands. */
export async function dispatchMessage(rt: DispatchRuntime, message: Message): Promise<boolean> {
  const match = matchMessage(rt, message);
  if (!match) return false;
  await runMessageCommand(rt, message, messageTarget(message), match.lookup, match.prefix, match.rawArgs);
  return true;
}

/** dispatchMessage with the framework's own error reply. Non-commands are ignored before anything is read from them. */
export async function handleMessage(rt: DispatchRuntime, message: Message): Promise<boolean> {
  const match = matchMessage(rt, message);
  if (!match) return false;
  let target: MessageTarget;
  try {
    target = messageTarget(message);
  } catch (error) {
    rt.options.logger.error("Could not read a message for its text command:", error);
    return false;
  }
  return answerFailures(rt.options, target, "message command", async () => {
    await runMessageCommand(rt, message, target, match.lookup, match.prefix, match.rawArgs);
    return true;
  });
}

function menuKindOf(interaction: ContextMenuCommandInteraction): ContextMenuKind | null {
  if (interaction.commandType === ApplicationCommandType.User) return "user";
  if (interaction.commandType === ApplicationCommandType.Message) return "message";
  return null;
}

export async function dispatchContextMenu(rt: DispatchRuntime, interaction: ContextMenuCommandInteraction): Promise<boolean> {
  const kind = menuKindOf(interaction);
  if (!kind) return false;
  const entry = rt.registry.contextMenu(kind, interaction.commandName);
  if (!entry) return false;
  const menu = entry.contextMenu;
  const path = `${kind}:${menu.name}`;
  const pass = await passGates(rt, {
    interaction,
    plugin: entry.plugin,
    path,
    label: menu.name,
    level: menu.level,
    cooldown: menu.cooldown,
    premiumOnly: menu.premiumOnly,
    guildOnly: menu.guildOnly,
    botPermissions: menu.botPermissions,
  });
  if (!pass) return true;
  const base = interactionContext(rt, entry.plugin, interaction, pass);
  const ctx: ContextMenuContext = { ...base, interaction, kind, commandName: menu.name };
  const mwCtx: MiddlewareContext = {
    kind: "contextMenu",
    plugin: entry.plugin.name,
    path,
    guildId: interaction.guildId,
    userId: interaction.user.id,
    level: pass.level,
    interaction,
    replyPrivately: base.replyPrivately,
  };
  await guarded(rt, "contextMenu", entry.plugin, path, `contextMenu ${path}`, pass, () => runChain(rt.options.middleware, mwCtx, () => menu.run(ctx)));
  return true;
}

export async function dispatchComponent(rt: DispatchRuntime, interaction: ComponentInteraction): Promise<boolean> {
  const parsed = parseCustomId(rt.options.customIdPrefix, interaction.customId);
  if (!parsed) {
    if (!rt.ownsCustomId(interaction.customId)) return false;
    await safeReply(interaction, rt.options.messages.staleComponent());
    return true;
  }
  const entry = rt.registry.component(parsed.plugin, parsed.handler);
  const component = entry?.component;
  if (!entry || !component || (parsed.version !== component.version && !(component.accepts ?? []).includes(parsed.version))) {
    rt.options.logger.debug(`Stale component ${interaction.customId}`);
    await safeReply(interaction, rt.options.messages.staleComponent());
    return true;
  }
  const ownerId = component.ownerArg === undefined ? null : (parsed.args[component.ownerArg] ?? "");
  const path = `${entry.plugin.name}/${component.name}`;
  const pass = await passGates(rt, {
    interaction,
    plugin: entry.plugin,
    path,
    label: component.label ?? entry.plugin.name,
    level: component.level,
    cooldown: component.cooldown,
    premiumOnly: component.premiumOnly,
    ownerId,
  });
  if (!pass) return true;
  const base = interactionContext(rt, entry.plugin, interaction, pass);
  const ctx: ComponentContext = { ...base, interaction, args: parsed.args, version: parsed.version };
  const mwCtx: MiddlewareContext = {
    kind: "component",
    plugin: entry.plugin.name,
    path,
    guildId: interaction.guildId,
    userId: interaction.user.id,
    level: pass.level,
    interaction,
    replyPrivately: base.replyPrivately,
  };
  await guarded(rt, "component", entry.plugin, path, `component ${path}`, pass, () => runChain(rt.options.middleware, mwCtx, () => component.run(ctx)));
  return true;
}

export async function dispatchAutocomplete(rt: DispatchRuntime, interaction: AutocompleteInteraction): Promise<boolean> {
  const entry = rt.registry.command(interaction.commandName);
  if (!entry?.command.autocomplete) return false;
  const group = typeof interaction.options.getSubcommandGroup === "function" ? interaction.options.getSubcommandGroup(false) : null;
  const resolved = resolveEntry(entry, interaction.options.getSubcommand(false), group);
  const level = resolved?.subcommand?.level ?? resolved?.group?.level ?? entry.command.level;
  const allowed =
    resolved !== null &&
    rt.isPluginEnabled(entry.plugin.name) &&
    !(await readOrDefault(rt, `plugin switches for guild ${String(interaction.guildId)}`, () => disabledInGuild(rt, entry.plugin, interaction.guildId), false)) &&
    (await levelAllows(rt, interaction, resolved.path, level));
  if (!allowed) {
    await interaction.respond([]).catch((error: unknown) => rt.options.logger.debug("Autocomplete answer failed:", error));
    return true;
  }
  const schema = entry.plugin.definition.config ?? {};
  const config = await readOrDefault(rt, `config for plugin ${entry.plugin.name}`, () => effectiveConfig(rt, entry.plugin, interaction.guildId), {
    values: defaultsOf(schema),
    issues: [],
  });
  await entry.command.autocomplete(interaction, { config: config.values });
  return true;
}
