/**
 * The checks every command and component goes through before its handler:
 * guild-only, plugin switched on, permission level, Premium, button owner,
 * then cooldown. The first failing check answers the member privately and
 * stops the run.
 */
import { PermissionsBitField, type PermissionResolvable } from "discord.js";
import { cooldownKey, normalizeCooldown, type CooldownInput, type CooldownStore } from "../cooldowns";
import { memberLevel, requiredLevel, NO_OVERRIDES, PERMISSIONS_STORE_KEY, permissionOverrideSchema, type Level, type PermissionOverrides } from "../permissions";
import { defaultsOf, type ConfigSchema } from "../config/schema";
import type { ResolvedConfig } from "../config/resolve";
import type { ConfigService } from "../storage/configService";
import { safeReply, type Repliable } from "../reply";
import type { Plugin } from "../types";
import type { ResolvedOptions } from "./options";
import { snapshotMember, type InteractionFacts } from "./member";
import { disabledInGuild, effectiveConfig } from "./pluginState";

export interface GateRuntime {
  readonly options: ResolvedOptions;
  readonly config: ConfigService;
  readonly cooldowns: CooldownStore;
  /** Whether the plugin is on bot-wide. */
  isPluginEnabled(name: string): boolean;
}

export interface GateInput {
  readonly interaction: InteractionFacts & Repliable;
  readonly plugin: Plugin;
  /** Used for level overrides and the cooldown key: "ping", "tags add" or "plugin/handler". */
  readonly path: string;
  /** How the member sees it named in replies: "/ping". */
  readonly label: string;
  readonly level?: Level;
  readonly cooldown?: CooldownInput;
  readonly premiumOnly?: boolean;
  readonly guildOnly?: boolean;
  /** The only user allowed to use it, when set. */
  readonly ownerId?: string | null;
  /** Bot permissions required to run (checked against interaction.appPermissions when present). */
  readonly botPermissions?: readonly PermissionResolvable[];
}

export interface GatePass {
  readonly config: ResolvedConfig<ConfigSchema>;
  readonly level: number;
  /** Gives the cooldown slot back (call when the handler fails). */
  release(): void;
}

export async function readOrDefault<T>(rt: GateRuntime, what: string, read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (rt.options.onConfigReadError === "throw") throw error;
    rt.options.logger.warn(`Could not read ${what}; using defaults.`, error);
    return fallback;
  }
}

/**
 * A guild's permission overrides, or null when they can't be read. Overrides
 * can restrict as well as grant, so a failed read never falls back to "no
 * overrides" (that could let a member past a restriction); the run stops.
 */
async function readOverrides(rt: GateRuntime, guildId: string | null): Promise<PermissionOverrides | null> {
  if (!guildId) return NO_OVERRIDES;
  try {
    return (await rt.config.get(guildId, PERMISSIONS_STORE_KEY, permissionOverrideSchema)).values;
  } catch (error) {
    rt.options.logger.warn(`Could not read permission overrides for guild ${guildId}; refusing the run.`, error);
    return null;
  }
}

/**
 * The level check on its own, without a reply: for autocomplete, which can't
 * answer with a message. Fails closed when the overrides can't be read.
 */
export async function levelAllows(rt: GateRuntime, interaction: InteractionFacts, path: string, declared: Level | undefined): Promise<boolean> {
  const overrides = await readOverrides(rt, interaction.guildId);
  if (!overrides) return false;
  const level = memberLevel(snapshotMember(interaction), overrides, rt.options.levelRules, rt.options.botOwnerIds);
  return level >= requiredLevel(path, declared, overrides);
}

function missingBotPermissions(interaction: InteractionFacts, required: readonly PermissionResolvable[] | undefined): string[] {
  if (!required?.length) return [];
  const raw = (interaction as { appPermissions?: { bitfield?: bigint } | bigint | null }).appPermissions;
  if (raw === undefined || raw === null) return [];
  const bitfield = typeof raw === "bigint" ? raw : typeof raw === "object" && typeof raw.bitfield === "bigint" ? raw.bitfield : null;
  if (bitfield === null) return [];
  return new PermissionsBitField(bitfield).missing(required);
}

export async function passGates(rt: GateRuntime, input: GateInput): Promise<GatePass | null> {
  const { interaction, plugin } = input;
  const messages = rt.options.messages;
  const guildId = interaction.guildId;

  if (input.guildOnly && !guildId) {
    await safeReply(interaction, messages.guildOnly());
    return null;
  }

  if (!rt.isPluginEnabled(plugin.name)) {
    await safeReply(interaction, messages.pluginDisabled(input.label, "bot"));
    return null;
  }

  const schema = plugin.definition.config ?? {};
  const [config, overrides, guildOff] = await Promise.all([
    readOrDefault(rt, `config for plugin ${plugin.name}`, () => effectiveConfig(rt, plugin, guildId), { values: defaultsOf(schema), issues: [] }),
    readOverrides(rt, guildId),
    readOrDefault(rt, `plugin switches for guild ${String(guildId)}`, () => disabledInGuild(rt, plugin, guildId), false),
  ]);
  if (guildOff) {
    await safeReply(interaction, messages.pluginDisabled(input.label, "guild"));
    return null;
  }
  if (!overrides) {
    await safeReply(interaction, messages.permissionsUnavailable());
    return null;
  }

  const level = memberLevel(snapshotMember(interaction), overrides, rt.options.levelRules, rt.options.botOwnerIds);
  const needed = requiredLevel(input.path, input.level, overrides);
  if (level < needed) {
    await safeReply(interaction, messages.missingLevel(needed, level));
    return null;
  }

  if (input.premiumOnly) {
    const premium = guildId && rt.options.premium ? await rt.options.premium.isPremium(guildId) : false;
    if (!premium) {
      await safeReply(interaction, messages.premiumOnly(rt.options.branding.name));
      return null;
    }
  }

  // An owner-only component whose id lost its owner argument ("") belongs to nobody, so it is refused too.
  if (input.ownerId !== undefined && input.ownerId !== null && input.ownerId !== interaction.user.id) {
    await safeReply(interaction, messages.notYours(input.label));
    return null;
  }

  if (guildId) {
    const missing = missingBotPermissions(interaction, input.botPermissions);
    if (missing.length) {
      await safeReply(interaction, messages.missingBotPermissions(missing));
      return null;
    }
  }

  const cooldown = normalizeCooldown(input.cooldown, rt.options.defaultCooldownMs);
  const key = cooldownKey(input.path, cooldown.scope, { userId: interaction.user.id, guildId, channelId: interaction.channelId });
  const wait = await rt.cooldowns.reserve(key, cooldown.ms, rt.options.now());
  if (wait !== null) {
    await safeReply(interaction, messages.cooldown(input.label, wait));
    return null;
  }

  return {
    config,
    level,
    release: () => {
      void Promise.resolve(rt.cooldowns.release(key)).catch((err: unknown) => rt.options.logger.warn("Cooldown release failed:", err));
    },
  };
}
