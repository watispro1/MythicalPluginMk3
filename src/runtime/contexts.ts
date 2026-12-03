/** The context objects handed to plugin handlers and hooks. */
import type { ChatInputCommandInteraction, Client } from "discord.js";
import type { CooldownTracker } from "../cooldowns";
import { safeReply } from "../reply";
import type { ComponentInteraction, EventContext, LifecycleContext, Plugin, PremiumAccess } from "../types";
import type { GatePass } from "./gates";
import type { ResolvedOptions } from "./options";

/** The parts of a Framework the contexts call back into. */
export interface ContextRuntime {
  readonly options: ResolvedOptions;
  readonly cooldowns: CooldownTracker;
  customId(plugin: string, handler: string, ...args: string[]): string;
  pluginConfig(plugin: string, guildId: string | null): Promise<Readonly<Record<string, unknown>>>;
  setPluginConfig(plugin: string, guildId: string, patch: Readonly<Record<string, unknown>>): Promise<Readonly<Record<string, unknown>>>;
  pluginEnabledIn(plugin: string, guildId: string | null): Promise<boolean>;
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
  return rt.cooldowns.reserve(`${plugin.name}#${key}`, ms);
}

/** The fields commands and components share. */
export function interactionContext(rt: ContextRuntime, plugin: Plugin, interaction: ComponentInteraction | ChatInputCommandInteraction, pass: GatePass) {
  return {
    plugin: plugin.name,
    guildId: interaction.guildId,
    userId: interaction.user.id,
    config: pass.config.values,
    configIssues: pass.config.issues,
    level: pass.level,
    branding: rt.options.branding,
    premium: premiumAccess(rt, interaction.guildId),
    log: rt.options.logger,
    customId: (handler: string, ...args: string[]) => rt.customId(plugin.name, handler, ...args),
    replyPrivately: (content: string) => safeReply(interaction, content),
    useCooldown: (key: string, ms: number) => useCooldown(rt, plugin, key, ms),
  };
}

export function lifecycleContext(rt: ContextRuntime, plugin: Plugin): LifecycleContext {
  return {
    plugin: plugin.name,
    branding: rt.options.branding,
    log: rt.options.logger,
    config: (guildId) => rt.pluginConfig(plugin.name, guildId),
    setConfig: (guildId, patch) => rt.setPluginConfig(plugin.name, guildId, patch),
    enabledIn: (guildId) => rt.pluginEnabledIn(plugin.name, guildId),
    useCooldown: (key, ms) => useCooldown(rt, plugin, key, ms),
  };
}

export function eventContext(rt: ContextRuntime, plugin: Plugin, client: Client): EventContext {
  return { ...lifecycleContext(rt, plugin), client };
}
