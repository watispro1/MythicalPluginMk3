import type { ChatInputCommandInteraction, ContextMenuCommandInteraction, Message } from "discord.js";
import type { ConfigStore } from "../storage/types";
import type { LevelRules } from "../permissions";
import { DEFAULT_LEVEL_RULES, describeLevel } from "../permissions";
import type { Branding, ComponentInteraction, FrameworkLogger, PremiumHooks } from "../types";
import type { AppDefinition } from "../app";
import type { ConfigSchema } from "../config/schema";
import { DefinitionError, type Issue } from "../errors";
import { isValidPrefix } from "../customId";
import { randomBytes } from "node:crypto";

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
  /** The bot lacks one or more Discord permissions declared in botPermissions. */
  missingBotPermissions(permissions: readonly string[]): string;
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
  missingBotPermissions: (permissions) => `I need the following permission${permissions.length === 1 ? "" : "s"} to run that: ${permissions.join(", ")}.`,
};

export type MiddlewareKind = "command" | "messageCommand" | "contextMenu" | "component";

export interface MiddlewareContext {
  readonly kind: MiddlewareKind;
  readonly plugin: string;
  /** "ping", "config channel set", "message ping", "user:User Info", or "greet/again". */
  readonly path: string;
  readonly guildId: string | null;
  readonly userId: string;
  readonly level: number;
  /** The interaction for slash commands, menus and components; absent for message commands. */
  readonly interaction?: ChatInputCommandInteraction | ContextMenuCommandInteraction | ComponentInteraction;
  /** The message, for kind "messageCommand". */
  readonly message?: Message;
  readonly replyPrivately: (content: string) => Promise<boolean>;
}

/**
 * Wraps command, message-command, context-menu and component handlers after gates pass.
 * Call `await next()` to continue; return without calling it to stop the run.
 */
export type Middleware = (ctx: MiddlewareContext, next: () => Promise<void>) => Promise<void> | void;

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

export interface FrameworkOptions<S extends ConfigSchema = ConfigSchema> {
  readonly branding: Branding;
  /** Where per-guild plugin config and permission overrides are kept. */
  readonly store: ConfigStore;
  /** Plugins to run, or leave out to run only the app's standalone handlers. */
  readonly plugins?: readonly unknown[];
  /** Standalone commands, context menus, components, events and config, without a plugin wrapper. */
  readonly app?: AppDefinition<S>;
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
  /** Prefix (or list of prefixes) for text commands. Default "!". Case-sensitive. */
  readonly prefix?: string | readonly string[];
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
  /**
   * How long unload(), unloadPlugin() and reloadPlugin() wait for a plugin's
   * running event handlers, listeners and timers to finish before its
   * onUnload runs. Default 10 seconds.
   */
  readonly drainTimeoutMs?: number;
  /** Onion middleware wrapping commands, context menus and components after gates pass. */
  readonly middleware?: readonly Middleware[];
  /** Injectable clock in milliseconds since the epoch; default Date.now(). */
  readonly now?: () => number;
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
  readonly prefixes: readonly string[];
  readonly reservedCommands: readonly string[];
  readonly messages: Messages;
  readonly logger: FrameworkLogger;
  readonly onError: ((error: unknown, info: { errorId: string; where: string }) => void) | null;
  readonly newErrorId: () => string;
  readonly drainTimeoutMs: number;
  readonly middleware: readonly Middleware[];
  readonly now: () => number;
}

const SILENT: FrameworkLogger = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };

const ERROR_ID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Eight characters from a cryptographic source, without the look-alikes I, L, O and U. */
function defaultErrorId(): string {
  return Array.from(randomBytes(8), (b) => ERROR_ID_ALPHABET[b % 32]).join("");
}

/** The messages option without entries set to undefined, so they can't erase a default. Wrong types are reported. */
function checkMessages(messages: Partial<Messages> | undefined, issues: Issue[]): Partial<Messages> {
  if (messages === undefined) return {};
  if (typeof messages !== "object" || messages === null) {
    issues.push({ path: "messages", message: "must be an object of functions" });
    return {};
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(messages)) {
    if (value === undefined) continue;
    // Keys the framework doesn't send are ignored, as before.
    if (!(key in DEFAULT_MESSAGES)) continue;
    if (typeof value !== "function") issues.push({ path: `messages.${key}`, message: "must be a function returning text" });
    else out[key] = value;
  }
  return out;
}

function isBigIntList(value: unknown): boolean {
  return Array.isArray(value) && value.every((v) => typeof v === "bigint");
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
  if (options.plugins !== undefined && !Array.isArray(options.plugins)) issues.push({ path: "plugins", message: "must be an array" });
  const app: unknown = options.app;
  if (app !== undefined && (typeof app !== "object" || app === null || Array.isArray(app))) {
    issues.push({ path: "app", message: "must be an object of commands, messageCommands, components, contextMenus, events and config" });
  }
  const prefix = options.customIdPrefix ?? prefixFromName(typeof name === "string" ? name : "");
  if (!isValidPrefix(prefix)) issues.push({ path: "customIdPrefix", message: "must be 1-16 lowercase letters, digits or -" });
  const prefixInput: unknown = options.prefix === undefined ? "!" : options.prefix;
  const prefixList = typeof prefixInput === "string" ? [prefixInput] : Array.isArray(prefixInput) ? prefixInput : [];
  const badPrefix = !prefixList.length || prefixList.some((p) => typeof p !== "string" || p.length < 1 || p.length > 16 || /\s/.test(p));
  if (badPrefix) issues.push({ path: "prefix", message: "must be a string or list of non-empty strings without spaces (1-16 characters)" });
  else if (new Set(prefixList).size !== prefixList.length) issues.push({ path: "prefix", message: "must not list a prefix twice" });
  const cooldown = options.defaultCooldownMs ?? 0;
  if (!Number.isInteger(cooldown) || cooldown < 0) issues.push({ path: "defaultCooldownMs", message: "must be a whole number, 0 or more" });
  if (options.botOwnerIds?.some((id) => !/^\d{17,20}$/.test(id))) issues.push({ path: "botOwnerIds", message: "must be Discord user ids" });
  if (options.overrideConfig !== undefined && typeof options.overrideConfig !== "function") issues.push({ path: "overrideConfig", message: "must be a function" });
  for (const key of ["onError", "newErrorId", "now"] as const) {
    if (options[key] !== undefined && typeof options[key] !== "function") issues.push({ path: key, message: "must be a function" });
  }
  const ttl = options.configCacheTtlMs;
  if (ttl !== undefined && (typeof ttl !== "number" || !Number.isFinite(ttl) || ttl < 0)) issues.push({ path: "configCacheTtlMs", message: "must be a number of milliseconds, 0 or more" });
  const drain = options.drainTimeoutMs;
  if (drain !== undefined && (typeof drain !== "number" || Number.isNaN(drain) || drain < 0)) issues.push({ path: "drainTimeoutMs", message: "must be a number of milliseconds, 0 or more" });
  const readError = options.onConfigReadError;
  if (readError !== undefined && readError !== "throw" && readError !== "defaults") issues.push({ path: "onConfigReadError", message: 'must be "throw" or "defaults"' });
  const rules = options.levelRules;
  if (rules !== undefined && (typeof rules !== "object" || rules === null || !isBigIntList(rules.admin) || !isBigIntList(rules.moderator))) {
    issues.push({ path: "levelRules", message: "must have admin and moderator lists of permission bits (bigint)" });
  }
  if (options.premium !== undefined && (typeof options.premium?.isPremium !== "function" || (options.premium.limit !== undefined && typeof options.premium.limit !== "function"))) {
    issues.push({ path: "premium", message: "must have an isPremium function (and limit, if set, must be a function)" });
  }
  const messages = checkMessages(options.messages, issues);
  for (const key of ["disabledPlugins", "reservedCommands"] as const) {
    const list: unknown = options[key];
    if (list !== undefined && (!Array.isArray(list) || list.some((v) => typeof v !== "string"))) issues.push({ path: key, message: "must be a list of names" });
  }
  const mwList: unknown = options.middleware;
  if (mwList !== undefined && (!Array.isArray(mwList) || mwList.some((fn) => typeof fn !== "function"))) {
    issues.push({ path: "middleware", message: "must be a list of functions" });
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
    prefixes: Object.freeze([...(prefixList as readonly string[])]),
    reservedCommands: Object.freeze([...(options.reservedCommands ?? [])]),
    messages: Object.freeze({ ...DEFAULT_MESSAGES, ...messages }),
    logger: options.logger ?? SILENT,
    onError: options.onError ?? null,
    newErrorId: options.newErrorId ?? defaultErrorId,
    drainTimeoutMs: options.drainTimeoutMs ?? 10_000,
    middleware: Object.freeze([...(options.middleware ?? [])]),
    now: options.now ?? (() => Date.now()),
  };
}
