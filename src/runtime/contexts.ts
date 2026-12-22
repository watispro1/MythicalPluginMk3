/** The context objects handed to plugin handlers and hooks. */
import type { AutocompleteInteraction, ChatInputCommandInteraction, Client, ContextMenuCommandInteraction } from "discord.js";
import type { ConfigSchema } from "../config/schema";
import type { ResolvedConfig } from "../config/resolve";
import type { CooldownStore } from "../cooldowns";
import { safeReply } from "../reply";
import { ERROR_CODES, FrameworkError } from "../errors";
import type { EventKey, PluginEventHandler } from "../events";
import type { ServiceKey } from "../services";
import type { AutocompleteContext, ComponentInteraction, EventContext, FrameworkLogger, LifecycleContext, Plugin, PremiumAccess } from "../types";
import type { GatePass } from "./gates";
import type { ResolvedOptions } from "./options";
import type { Scopes } from "./scope";

/** The parts of a Framework the contexts call back into. */
export interface ContextRuntime {
  readonly options: ResolvedOptions;
  readonly cooldowns: CooldownStore;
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

async function useCooldown(rt: ContextRuntime, plugin: Plugin, key: string, ms: number): Promise<number | null> {
  if (typeof key !== "string" || !key) throw new TypeError("useCooldown needs a non-empty key");
  if (!Number.isFinite(ms) || ms < 0) throw new TypeError("useCooldown needs a duration in milliseconds, 0 or more");
  return rt.cooldowns.reserve(`${plugin.name}#${key}`, ms, rt.options.now());
}

/** The fields commands, context menus and components share. */
export function interactionContext(
  rt: ContextRuntime,
  plugin: Plugin,
  interaction: ComponentInteraction | ChatInputCommandInteraction | ContextMenuCommandInteraction,
  pass: GatePass,
) {
  return {
    plugin: plugin.name,
    guildId: interaction.guildId,
    userId: interaction.user.id,
    config: pass.config.values,
    configIssues: pass.config.issues,
    setConfig: (patch: Readonly<Record<string, unknown>>) => {
      if (interaction.guildId === null) {
        return Promise.reject(new FrameworkError(ERROR_CODES.guildOnly, "setConfig() requires a guild interaction"));
      }
      return rt.setPluginConfig(plugin.name, interaction.guildId, patch);
    },
    level: pass.level,
    branding: rt.options.branding,
    premium: premiumAccess(rt, interaction.guildId),
    log: rt.pluginLogger(plugin.name),
    customId: (handler: string, ...args: string[]) => rt.customId(plugin.name, handler, ...args),
    replyPrivately: (content: string) => safeReply(interaction, content),
    useCooldown: (key: string, ms: number) => useCooldown(rt, plugin, key, ms),
    service: <T = unknown>(key: ServiceKey<T> | string) => rt.service(key),
    requireService: <T = unknown>(key: ServiceKey<T> | string) => rt.requireService(key),
    emitEvent: <T>(key: EventKey<T> | string, payload: T) => rt.emitEvent(key, payload),
  };
}

export function autocompleteContext(
  rt: ContextRuntime,
  plugin: Plugin,
  interaction: AutocompleteInteraction,
  config: ResolvedConfig<ConfigSchema>,
  commandPath: string,
): AutocompleteContext {
  return {
    plugin: plugin.name,
    guildId: interaction.guildId,
    userId: interaction.user.id,
    config: config.values,
    configIssues: config.issues,
    branding: rt.options.branding,
    premium: premiumAccess(rt, interaction.guildId),
    log: rt.pluginLogger(plugin.name),
    interaction,
    commandPath,
    service: <T = unknown>(key: ServiceKey<T> | string) => rt.service(key),
    requireService: <T = unknown>(key: ServiceKey<T> | string) => rt.requireService(key),
  };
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
