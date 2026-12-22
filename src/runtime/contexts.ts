/** The context objects handed to plugin handlers and hooks. */
import type { ChatInputCommandInteraction, Client, ContextMenuCommandInteraction } from "discord.js";
import type { CooldownTracker } from "../cooldowns";
import { safeReply } from "../reply";
import type { EventKey, PluginEventHandler } from "../events";
import type { ServiceKey } from "../services";
import type { ComponentInteraction, EventContext, FrameworkLogger, LifecycleContext, Plugin, PremiumAccess } from "../types";
import type { GatePass } from "./gates";
import type { ResolvedOptions } from "./options";
import type { Scopes } from "./scope";

/** The parts of a Framework the contexts call back into. */
export interface ContextRuntime {
  readonly options: ResolvedOptions;
  readonly cooldowns: CooldownTracker;
  customId(plugin: string, handler: string, ...args: string[]): string;
  pluginConfig(plugin: string, guildId: string | null): Promise<Readonly<Record<string, unknown>>>;
  setPluginConfig(plugin: string, guildId: string, patch: Readonly<Record<string, unknown>>): Promise<Readonly<Record<string, unknown>>>;
  pluginEnabledIn(plugin: string, guildId: string | null): Promise<boolean>;
  /** The plugin's scoped logger. */
  pluginLogger(plugin: string): FrameworkLogger;
  service<T = unknown>(key: ServiceKey<T> | string): T | undefined;
  requireService<T = unknown>(key: ServiceKey<T> | string): T;
  emitEvent<T>(key: EventKey<T> | string, payload: T): Promise<number>;
  onPluginEvent<T>(plugin: Plugin, key: EventKey<T> | string, handler: PluginEventHandler<T>): () => void;
  readonly scopes: Scopes;
}

function premiumAccess(rt: ContextRuntime, guildId: string | null): PremiumAccess {
  const hooks = rt.options.premium;
  return {
    isPremium: async () => (guildId && hooks ? hooks.isPremium(guildId) : false),
    limit: async (key, free) => (guildId && hooks?.limit ? hooks.limit(guildId, key, free) : free),
  };
}

function useCooldown(rt: ContextRuntime, plugin: Plugin, key: string, ms: number): number | null {
  if (typeof key !== "string" || !key) throw new TypeError("useCooldown needs a non-empty key");
  if (!Number.isFinite(ms) || ms < 0) throw new TypeError("useCooldown needs a duration in milliseconds, 0 or more");
  return rt.cooldowns.reserve(`${plugin.name}#${key}`, ms, rt.options.now());
}

/** The fields commands, context menus, components and message commands share. */
export function baseContext(
  rt: ContextRuntime,
  plugin: Plugin,
  ids: { readonly guildId: string | null; readonly userId: string },
  pass: GatePass,
  replyPrivately: (content: string) => Promise<boolean>,
) {
  return {
    plugin: plugin.name,
    guildId: ids.guildId,
    userId: ids.userId,
    config: pass.config.values,
    configIssues: pass.config.issues,
    level: pass.level,
    branding: rt.options.branding,
    premium: premiumAccess(rt, ids.guildId),
    log: rt.pluginLogger(plugin.name),
    customId: (handler: string, ...args: string[]) => rt.customId(plugin.name, handler, ...args),
    replyPrivately,
    useCooldown: (key: string, ms: number) => useCooldown(rt, plugin, key, ms),
    service: <T = unknown>(key: ServiceKey<T> | string) => rt.service(key),
    requireService: <T = unknown>(key: ServiceKey<T> | string) => rt.requireService(key),
    emitEvent: <T>(key: EventKey<T> | string, payload: T) => rt.emitEvent(key, payload),
  };
}

/** The fields commands, context menus and components share. */
export function interactionContext(
  rt: ContextRuntime,
  plugin: Plugin,
  interaction: ComponentInteraction | ChatInputCommandInteraction | ContextMenuCommandInteraction,
  pass: GatePass,
) {
  return baseContext(rt, plugin, { guildId: interaction.guildId, userId: interaction.user.id }, pass, (content) => safeReply(interaction, content));
}

export function lifecycleContext(rt: ContextRuntime, plugin: Plugin): LifecycleContext {
  return {
    plugin: plugin.name,
    branding: rt.options.branding,
    log: rt.pluginLogger(plugin.name),
    config: (guildId) => rt.pluginConfig(plugin.name, guildId),
    setConfig: (guildId, patch) => rt.setPluginConfig(plugin.name, guildId, patch),
    enabledIn: (guildId) => rt.pluginEnabledIn(plugin.name, guildId),
    useCooldown: (key, ms) => useCooldown(rt, plugin, key, ms),
    on: (event, handler) => rt.scopes.addListener(plugin, event, handler as (...args: unknown[]) => unknown),
    onCleanup: (fn) => rt.scopes.addCleanup(plugin, fn),
    setTimeout: (fn, ms) => rt.scopes.addTimer(plugin, fn, ms, false),
    setInterval: (fn, ms) => rt.scopes.addTimer(plugin, fn, ms, true),
    service: <T = unknown>(key: ServiceKey<T> | string) => rt.service(key),
    requireService: <T = unknown>(key: ServiceKey<T> | string) => rt.requireService(key),
    emitEvent: <T>(key: EventKey<T> | string, payload: T) => rt.emitEvent(key, payload),
    onEvent: <T>(key: EventKey<T> | string, handler: PluginEventHandler<T>) => rt.onPluginEvent(plugin, key, handler),
  };
}

export function eventContext(rt: ContextRuntime, plugin: Plugin, client: Client): EventContext {
  return { ...lifecycleContext(rt, plugin), client };
}
