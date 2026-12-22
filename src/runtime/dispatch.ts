/**
 * Interaction dispatch for commands, context menus, components and autocomplete,
 * plus the middleware chain that wraps handlers after gates pass.
 */
import {
  ApplicationCommandType,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type ContextMenuCommandInteraction,
} from "discord.js";
import { parseCustomId } from "../customId";
import { defaultsOf } from "../config/schema";
import { resolveEntry, type PluginRegistry } from "../registry";
import { safeReply } from "../reply";
import type { CommandContext, ComponentContext, ComponentInteraction, ContextMenuContext, ContextMenuKind, Plugin } from "../types";
import { autocompleteContext, interactionContext, type ContextRuntime } from "./contexts";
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
  const work = (async () => {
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
  })();
  return rt.scopes.track(plugin.name, work);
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
  if (!entry) return false;
  const group = typeof interaction.options.getSubcommandGroup === "function" ? interaction.options.getSubcommandGroup(false) : null;
  const resolved = resolveEntry(entry, interaction.options.getSubcommand(false), group);
  const handler = resolved?.subcommand?.autocomplete
    ? resolved.subcommand.autocomplete.bind(resolved.subcommand)
    : entry.command.autocomplete?.bind(entry.command);
  if (!handler) return false;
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
  const ctx = autocompleteContext(rt, entry.plugin, interaction, config, resolved.path);
  const start = performance.now();
  let failed = false;
  const work = (async () => {
    try {
      await handler(ctx);
    } catch (error) {
      failed = true;
      rt.reportError(entry.plugin, error, `autocomplete /${resolved.path}`);
      throw error;
    } finally {
      rt.metrics.record("autocomplete", entry.plugin.name, resolved.path, performance.now() - start, failed);
    }
  })();
  await rt.scopes.track(entry.plugin.name, work);
  return true;
}
