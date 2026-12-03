import type { ConfigStore } from "../storage/types";
import type { LevelRules } from "../permissions";
import { DEFAULT_LEVEL_RULES, describeLevel } from "../permissions";
import type { Branding, FrameworkLogger, PremiumHooks } from "../types";
import { DefinitionError, type Issue } from "../errors";
import { isValidPrefix } from "../customId";

/** Every member-facing sentence the framework sends, so a fork can reword or translate them. */
export interface Messages {
  guildOnly(): string;
  missingLevel(required: number, current: number): string;
  /** Permission overrides couldn't be read, so the run was refused rather than guessed. */
  permissionsUnavailable(): string;
  premiumOnly(botName: string): string;
  cooldown(label: string, waitSeconds: number): string;
  notYours(label: string): string;
  staleComponent(): string;
  failed(errorId: string): string;
  /** The plugin is turned off: everywhere ("bot") or in this server ("guild"). */
  pluginDisabled(label: string, scope: "bot" | "guild"): string;
}

export const DEFAULT_MESSAGES: Messages = {
  guildOnly: () => "This command only works in a server.",
  missingLevel: (required, current) => `You need ${describeLevel(required)} to use this; you have ${describeLevel(current)}.`,
  permissionsUnavailable: () => "I can't check this server's permission settings right now, so I didn't run that. Try again in a moment.",
  premiumOnly: (botName) => `This needs ${botName} Premium in this server.`,
  cooldown: (label, wait) => `Please wait ${wait}s before using ${label} again.`,
  notYours: (label) => `These buttons belong to whoever ran ${label}. Run it yourself to get your own.`,
  staleComponent: () => "That button or menu is from an older version and no longer works. Run the command again to get a fresh one.",
  failed: (errorId) => `Something went wrong. Error ID: ${errorId}`,
  pluginDisabled: (label, scope) => (scope === "guild" ? `${label} is turned off in this server.` : `${label} is turned off right now.`),
};

export interface ConfigOverrideInput {
  readonly guildId: string;
  readonly plugin: string;
  /** The guild's stored config, already checked against the schema. */
  readonly values: Readonly<Record<string, unknown>>;
}

/**
 * Changes a guild's config as plugins see it, without saving anything: cap a
 * limit for guilds without Premium, or force a setting for one server. Return
 * the keys to replace, or nothing to leave the config as it is.
 */
export type ConfigOverrideHook = (
  input: ConfigOverrideInput,
) => Readonly<Record<string, unknown>> | null | undefined | void | Promise<Readonly<Record<string, unknown>> | null | undefined | void>;

export interface FrameworkOptions {
  readonly branding: Branding;
  /** Where per-guild plugin config and permission overrides are kept. */
  readonly store: ConfigStore;
  readonly plugins: readonly unknown[];
  /** First part of every customId this framework makes and routes. Default: the bot name, lowercased, letters and digits only. */
  readonly customIdPrefix?: string;
  readonly configCacheTtlMs?: number;
  /**
   * What to do when a plugin's config can't be read during an interaction:
   * "defaults" runs the plugin with default config and logs a warning; "throw"
   * (the default) fails the interaction. Permission overrides never fall back:
   * when they can't be read the run is refused with `permissionsUnavailable`.
   */
  readonly onConfigReadError?: "throw" | "defaults";
  /** Cooldown for commands and components that don't set one. Default 0 (none). */
  readonly defaultCooldownMs?: number;
  readonly levelRules?: LevelRules;
  /** User ids that always have the developer level. */
  readonly botOwnerIds?: readonly string[];
  readonly premium?: PremiumHooks;
  /**
   * Called on every guild config read. What it returns is checked against the
   * plugin's schema; keys that don't fit are dropped and listed in configIssues.
   */
  readonly overrideConfig?: ConfigOverrideHook;
  /** Plugins that start turned off; enablePlugin() turns them on. */
  readonly disabledPlugins?: readonly string[];
  /** Command names the host bot registers itself, so a plugin can't take one by mistake. */
  readonly reservedCommands?: readonly string[];
  readonly messages?: Partial<Messages>;
  readonly logger?: FrameworkLogger;
  /** Called after an unhandled error, when the framework itself answers the interaction. */
  readonly onError?: (error: unknown, info: { errorId: string; where: string }) => void;
  /** Makes error ids; injectable for tests. */
  readonly newErrorId?: () => string;
}

export interface ResolvedOptions {
  readonly branding: Branding;
  readonly store: ConfigStore;
  readonly customIdPrefix: string;
  readonly configCacheTtlMs: number;
  readonly onConfigReadError: "throw" | "defaults";
  readonly defaultCooldownMs: number;
  readonly levelRules: LevelRules;
  readonly botOwnerIds: readonly string[];
  readonly premium: PremiumHooks | null;
  readonly overrideConfig: ConfigOverrideHook | null;
  readonly disabledPlugins: readonly string[];
  readonly reservedCommands: readonly string[];
  readonly messages: Messages;
  readonly logger: FrameworkLogger;
  readonly onError: ((error: unknown, info: { errorId: string; where: string }) => void) | null;
  readonly newErrorId: () => string;
}

const SILENT: FrameworkLogger = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };

function defaultErrorId(): string {
  return Math.random().toString(36).slice(2, 10).toUpperCase();
}

export function prefixFromName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16) || "bot";
}

/** Checks options and fills defaults. Throws one DefinitionError listing every bad option. */
export function resolveOptions(options: FrameworkOptions): ResolvedOptions {
  const issues: Issue[] = [];
  const name = options.branding?.name;
  if (typeof name !== "string" || !name.trim()) issues.push({ path: "branding.name", message: "is required" });
  if (!options.store || typeof options.store.load !== "function") issues.push({ path: "store", message: "must implement ConfigStore" });
  if (!Array.isArray(options.plugins)) issues.push({ path: "plugins", message: "must be an array" });
  const prefix = options.customIdPrefix ?? prefixFromName(typeof name === "string" ? name : "");
  if (!isValidPrefix(prefix)) issues.push({ path: "customIdPrefix", message: "must be 1-16 lowercase letters, digits or -" });
  const cooldown = options.defaultCooldownMs ?? 0;
  if (!Number.isInteger(cooldown) || cooldown < 0) issues.push({ path: "defaultCooldownMs", message: "must be a whole number, 0 or more" });
  if (options.botOwnerIds?.some((id) => !/^\d{17,20}$/.test(id))) issues.push({ path: "botOwnerIds", message: "must be Discord user ids" });
  if (options.overrideConfig !== undefined && typeof options.overrideConfig !== "function") issues.push({ path: "overrideConfig", message: "must be a function" });
  for (const key of ["disabledPlugins", "reservedCommands"] as const) {
    const list: unknown = options[key];
    if (list !== undefined && (!Array.isArray(list) || list.some((v) => typeof v !== "string"))) issues.push({ path: key, message: "must be a list of names" });
  }
  if (issues.length) throw new DefinitionError("Framework options are invalid", issues);

  return {
    branding: Object.freeze({ ...options.branding }),
    store: options.store,
    customIdPrefix: prefix,
    configCacheTtlMs: options.configCacheTtlMs ?? 60_000,
    onConfigReadError: options.onConfigReadError ?? "throw",
    defaultCooldownMs: cooldown,
    levelRules: options.levelRules ?? DEFAULT_LEVEL_RULES,
    botOwnerIds: Object.freeze([...(options.botOwnerIds ?? [])]),
    premium: options.premium ?? null,
    overrideConfig: options.overrideConfig ?? null,
    disabledPlugins: Object.freeze([...(options.disabledPlugins ?? [])]),
    reservedCommands: Object.freeze([...(options.reservedCommands ?? [])]),
    messages: { ...DEFAULT_MESSAGES, ...options.messages },
    logger: options.logger ?? SILENT,
    onError: options.onError ?? null,
    newErrorId: options.newErrorId ?? defaultErrorId,
  };
}
