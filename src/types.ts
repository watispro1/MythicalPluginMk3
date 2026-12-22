import type {
  AnySelectMenuInteraction,
  AutocompleteInteraction,
  ButtonInteraction,
  ChatInputCommandInteraction,
  Client,
  ClientEvents,
  ContextMenuCommandInteraction,
  LocalizationMap,
  ModalSubmitInteraction,
  PermissionResolvable,
  SlashCommandBuilder,
  SlashCommandOptionsOnlyBuilder,
  SlashCommandSubcommandBuilder,
} from "discord.js";
import type { ConfigOf, ConfigSchema } from "./config/schema";
import type { Issue } from "./errors";
import type { CooldownInput } from "./cooldowns";
import type { Level } from "./permissions";
import type { EventKey, PluginEventHandler } from "./events";
import type { ServiceKey } from "./services";
import type { Middleware } from "./runtime/options";
import { FRAMEWORK_NAME } from "./meta";

export type ComponentInteraction = ButtonInteraction | AnySelectMenuInteraction | ModalSubmitInteraction;

export interface FrameworkLogger {
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

/** How the bot presents itself. Forks set their own; nothing in the framework assumes a name. */
export interface Branding {
  readonly name: string;
  /** Embed colour plugins can use, as a 0xRRGGBB number. */
  readonly color?: number;
  readonly supportUrl?: string;
}

/** Premium checks the host bot provides. Without them every guild is treated as free. */
export interface PremiumHooks {
  isPremium(guildId: string): Promise<boolean>;
  /** The limit for `key` in this guild; `free` is what the plugin uses when the host has no rule for it. */
  limit?(guildId: string, key: string, free: number): Promise<number>;
}

export interface PremiumAccess {
  isPremium(): Promise<boolean>;
  limit(key: string, free: number): Promise<number>;
}

interface BaseContext<S extends ConfigSchema> {
  readonly plugin: string;
  readonly guildId: string | null;
  readonly userId: string;
  /** This guild's config for the plugin (the defaults in DMs). */
  readonly config: ConfigOf<S>;
  /** Stored config values that were ignored because they don't fit the schema. */
  readonly configIssues: readonly Issue[];
  /** Save part of this guild's config for this plugin. Throws FrameworkError("guild_only") in DMs. */
  setConfig(patch: Partial<ConfigOf<S>>): Promise<ConfigOf<S>>;
  /** The member's permission level in this guild. */
  readonly level: number;
  readonly branding: Branding;
  readonly premium: PremiumAccess;
  readonly log: FrameworkLogger;
  /** A customId for one of this plugin's components, at that component's current version. */
  customId(handler: string, ...args: string[]): string;
  /** Answer privately without throwing (reply, edit or follow-up as the interaction allows). */
  replyPrivately(content: string): Promise<boolean>;
  /** See LifecycleContext.useCooldown. */
  useCooldown(key: string, ms: number): Promise<number | null>;
  /** Read a service exposed by another loaded plugin (undefined when not loaded, disabled or unset). */
  service<T = unknown>(key: ServiceKey<T> | string): T | undefined;
  /** Like service(), but throws FrameworkError("service_unavailable") when the service is not available. */
  requireService<T = unknown>(key: ServiceKey<T> | string): T;
  /** Emit a typed inter-plugin event to all active subscribers. Returns how many handlers ran. */
  emitEvent<T>(key: EventKey<T> | string, payload: T): Promise<number>;
}

export interface CommandContext<S extends ConfigSchema = ConfigSchema> extends BaseContext<S> {
  readonly interaction: ChatInputCommandInteraction;
  /** "ping", "tags add" for a subcommand, or "config channel set" for a subcommand in a group. */
  readonly commandPath: string;
}

export type ContextMenuKind = "user" | "message";

export interface ContextMenuContext<S extends ConfigSchema = ConfigSchema> extends BaseContext<S> {
  readonly interaction: ContextMenuCommandInteraction;
  readonly kind: ContextMenuKind;
  readonly commandName: string;
}

export interface ComponentContext<S extends ConfigSchema = ConfigSchema> extends BaseContext<S> {
  readonly interaction: ComponentInteraction;
  readonly args: readonly string[];
  /** The version the pressed customId was made with (may be older than the current one). */
  readonly version: number;
}

export interface ButtonContext<S extends ConfigSchema = ConfigSchema> extends BaseContext<S> {
  readonly interaction: ButtonInteraction;
  readonly args: readonly string[];
  readonly version: number;
}

export interface SelectMenuContext<S extends ConfigSchema = ConfigSchema> extends BaseContext<S> {
  readonly interaction: AnySelectMenuInteraction;
  readonly args: readonly string[];
  readonly version: number;
}

/** Auto-defer mode run after gates pass and before middleware/handler. */
export type DeferMode = boolean | "ephemeral" | "update";

export interface AutocompleteContext<S extends ConfigSchema = ConfigSchema> {
  readonly plugin: string;
  readonly guildId: string | null;
  readonly userId: string;
  /** This guild's config for the plugin (the defaults in DMs). */
  readonly config: ConfigOf<S>;
  /** Stored config values that were ignored because they don't fit the schema. */
  readonly configIssues: readonly Issue[];
  readonly branding: Branding;
  readonly premium: PremiumAccess;
  readonly log: FrameworkLogger;
  readonly interaction: AutocompleteInteraction;
  /** "ping", "tags add" for a subcommand, or "config channel set" for a subcommand in a group. */
  readonly commandPath: string;
  /** Read a service exposed by another loaded plugin (undefined when not loaded, disabled or unset). */
  service<T = unknown>(key: ServiceKey<T> | string): T | undefined;
  /** Like service(), but throws FrameworkError("service_unavailable") when the service is not available. */
  requireService<T = unknown>(key: ServiceKey<T> | string): T;
}

export interface LifecycleContext<S extends ConfigSchema = ConfigSchema> {
  readonly plugin: string;
  readonly branding: Branding;
  readonly log: FrameworkLogger;
  /** Read a guild's config for this plugin outside an interaction. */
  config(guildId: string | null): Promise<ConfigOf<S>>;
  /** Save part of a guild's config; throws ConfigValidationError when the values don't fit the schema. */
  setConfig(guildId: string, patch: Partial<ConfigOf<S>>): Promise<ConfigOf<S>>;
  /**
   * Whether this plugin is on for a guild: enabled bot-wide and not turned off
   * in that guild. Event handlers use it, since events aren't filtered for them.
   */
  enabledIn(guildId: string | null): Promise<boolean>;
  /**
   * A cooldown of the plugin's own, e.g. one XP grant per user per minute.
   * Returns null and starts the cooldown when `key` is free, otherwise the
   * whole seconds left. Keys are kept per plugin, so two plugins never share one.
   */
  useCooldown(key: string, ms: number): Promise<number | null>;
  /**
   * Listen to a client event for as long as the plugin is loaded. The listener
   * comes off by itself when the plugin unloads, is reloaded or is turned off
   * bot-wide (and comes back when it is turned on again). Errors are isolated
   * like those of `events` handlers. Before attach() the listener waits and is
   * added when the framework attaches. Returns a function that removes it early.
   */
  on<K extends keyof ClientEvents>(event: K, handler: (...args: ClientEvents[K]) => unknown): () => void;
  /** Run `fn` when the plugin unloads or is reloaded (after onUnload), last registered first. Returns a function that cancels it. */
  onCleanup(fn: () => unknown): () => void;
  /** setTimeout that is cleared when the plugin unloads. Errors are isolated. Returns a function that cancels it. */
  setTimeout(fn: () => unknown, ms: number): () => void;
  /** setInterval that is cleared when the plugin unloads. Errors are isolated. Returns a function that cancels it. */
  setInterval(fn: () => unknown, ms: number): () => void;
  /** Read a service exposed by another loaded plugin (undefined when not loaded, disabled or unset). */
  service<T = unknown>(key: ServiceKey<T> | string): T | undefined;
  /** Like service(), but throws FrameworkError("service_unavailable") when the service is not available. */
  requireService<T = unknown>(key: ServiceKey<T> | string): T;
  /** Emit a typed inter-plugin event to all active subscribers. Returns how many handlers ran. */
  emitEvent<T>(key: EventKey<T> | string, payload: T): Promise<number>;
  /** Subscribe to a typed inter-plugin event; automatically removed on unload/reload and paused while disabled. */
  onEvent<T>(key: EventKey<T> | string, handler: PluginEventHandler<T>): () => void;
}

/** Where a plugin's handler failed, for its onError hook. */
export interface PluginErrorInfo {
  /** "command /ping", "component greet/again", "event guildCreate", "listener messageCreate", "timer", "cleanup". */
  readonly where: string;
}

/** What onConfigChange receives after a guild's config for the plugin was saved. */
export interface ConfigChange<S extends ConfigSchema = ConfigSchema> {
  readonly guildId: string;
  readonly values: ConfigOf<S>;
  readonly previous: ConfigOf<S>;
  /** The keys whose value differs between `previous` and `values`. Never empty. */
  readonly changed: readonly (keyof ConfigOf<S> & string)[];
}

export interface EventContext<S extends ConfigSchema = ConfigSchema> extends LifecycleContext<S> {
  readonly client: Client;
}

/** Extra fields a host bot reads (help category, docs flags); the framework passes them through untouched. */
export type Meta = Readonly<Record<string, string | number | boolean>>;

interface Gated {
  /** Level needed to run it; default "everyone". A guild can override it per command. */
  readonly level?: Level;
  /** Milliseconds per user, or `{ ms, scope }`. Defaults to the framework's defaultCooldownMs. */
  readonly cooldown?: CooldownInput;
  /** Only guilds with Premium may use it. */
  readonly premiumOnly?: boolean;
  /** Auto-defer the interaction after gates pass and before middleware/handler runs. */
  readonly defer?: DeferMode;
}

export interface SubcommandDefinition<S extends ConfigSchema = ConfigSchema> extends Gated {
  readonly name: string;
  readonly description: string;
  readonly nameLocalizations?: LocalizationMap;
  readonly descriptionLocalizations?: LocalizationMap;
  /** Bot permissions required for this subcommand (checked against interaction.appPermissions). */
  readonly botPermissions?: readonly PermissionResolvable[];
  options?(builder: SlashCommandSubcommandBuilder): SlashCommandSubcommandBuilder;
  run(ctx: CommandContext<S>): Promise<void>;
  autocomplete?(ctx: AutocompleteContext<S>): Promise<void>;
}

export interface SubcommandGroupDefinition<S extends ConfigSchema = ConfigSchema> extends Gated {
  readonly name: string;
  readonly description: string;
  readonly nameLocalizations?: LocalizationMap;
  readonly descriptionLocalizations?: LocalizationMap;
  readonly botPermissions?: readonly PermissionResolvable[];
  readonly subcommands: readonly SubcommandDefinition<S>[];
}

export interface CommandDefinition<S extends ConfigSchema = ConfigSchema> extends Gated {
  readonly name: string;
  readonly description: string;
  readonly nameLocalizations?: LocalizationMap;
  readonly descriptionLocalizations?: LocalizationMap;
  /** Hidden in DMs and refused outside a guild. */
  readonly guildOnly?: boolean;
  /** Discord's default_member_permissions: who sees the command before a server changes it. */
  readonly defaultMemberPermissions?: PermissionResolvable;
  /** Bot permissions required to run this command (checked against interaction.appPermissions when available). */
  readonly botPermissions?: readonly PermissionResolvable[];
  readonly meta?: Meta;
  options?(builder: SlashCommandBuilder): SlashCommandOptionsOnlyBuilder | SlashCommandBuilder;
  /** Set either `run` or `subcommands`/`subcommandGroups`, not both. */
  run?(ctx: CommandContext<S>): Promise<void>;
  readonly subcommands?: readonly SubcommandDefinition<S>[];
  readonly subcommandGroups?: readonly SubcommandGroupDefinition<S>[];
  autocomplete?(ctx: AutocompleteContext<S>): Promise<void>;
}

export interface ContextMenuDefinition<S extends ConfigSchema = ConfigSchema> extends Gated {
  /** Display name in Discord's right-click menu (1-32 characters). */
  readonly name: string;
  readonly kind: ContextMenuKind;
  readonly nameLocalizations?: LocalizationMap;
  readonly guildOnly?: boolean;
  readonly defaultMemberPermissions?: PermissionResolvable;
  readonly botPermissions?: readonly PermissionResolvable[];
  readonly meta?: Meta;
  run(ctx: ContextMenuContext<S>): Promise<void>;
}

export interface ComponentDefinition<S extends ConfigSchema = ConfigSchema> extends Gated {
  /** The handler part of the customId. */
  readonly name: string;
  /** Current version; new customIds are made with it. */
  readonly version: number;
  /** Older versions this handler still understands. Anything else gets the "stale button" reply. */
  readonly accepts?: readonly number[];
  /** How the component is named in replies to the member, e.g. "/ping". Defaults to the plugin name. */
  readonly label?: string;
  /** Index of the customId argument holding the user who may press it; others are told it isn't theirs. */
  readonly ownerArg?: number;
  /** Refused outside a guild. */
  readonly guildOnly?: boolean;
  /** Bot permissions required to run this component (checked against interaction.appPermissions when available). */
  readonly botPermissions?: readonly PermissionResolvable[];
  run(ctx: ComponentContext<S>): Promise<void>;
}

export interface ButtonDefinition<S extends ConfigSchema = ConfigSchema> extends Omit<ComponentDefinition<S>, "run"> {
  run(ctx: ButtonContext<S>): Promise<void>;
}

export interface SelectMenuDefinition<S extends ConfigSchema = ConfigSchema> extends Omit<ComponentDefinition<S>, "run"> {
  run(ctx: SelectMenuContext<S>): Promise<void>;
}

export type PluginEvents<S extends ConfigSchema = ConfigSchema> = {
  readonly [K in keyof ClientEvents]?: (ctx: EventContext<S>, ...args: ClientEvents[K]) => Promise<void> | void;
};

export interface PluginDefinition<S extends ConfigSchema = ConfigSchema> {
  /** Lowercase letters, digits and dashes; also the config key and the customId segment. */
  readonly name: string;
  readonly description?: string;
  readonly config?: S;
  readonly commands?: readonly CommandDefinition<S>[];
  readonly contextMenus?: readonly ContextMenuDefinition<S>[];
  readonly components?: readonly ComponentDefinition<S>[];
  readonly events?: PluginEvents<S>;
  readonly meta?: Meta;
  /** This plugin's own version (semver, e.g. "1.2.0"). Other plugins can require a range of it in dependsOn. */
  readonly version?: string;
  /**
   * Plugins this one needs, by name, optionally with a semver range: `"db"`,
   * `"economy@^1.2.0"`. They load and get ready before it, and unload after it.
   */
  readonly dependsOn?: readonly string[];
  /** False keeps the plugin on in every guild (a settings plugin, say). Default true. */
  readonly canDisable?: boolean;
  /** Per-plugin onion middleware running after global middleware and before handlers. */
  readonly middleware?: readonly Middleware[];
  /**
   * Optional factory run right after onLoad to expose a service object to
   * dependents via ctx.service(key) and framework.service(key). Replaced
   * automatically on reloadPlugin() and cleared on unload.
   */
  provides?(ctx: LifecycleContext<S>): unknown;
  onLoad?(ctx: LifecycleContext<S>): Promise<void> | void;
  onReady?(ctx: EventContext<S>): Promise<void> | void;
  onUnload?(ctx: LifecycleContext<S>): Promise<void> | void;
  /** Runs after the plugin is turned back on bot-wide with enablePlugin(). */
  onEnable?(ctx: LifecycleContext<S>): Promise<void> | void;
  /** Runs after the plugin is turned off bot-wide with disablePlugin() and its event listeners are removed. */
  onDisable?(ctx: LifecycleContext<S>): Promise<void> | void;
  /** Runs after this framework saved a change to a guild's config for the plugin. Errors are logged, not thrown. */
  onConfigChange?(ctx: LifecycleContext<S>, change: ConfigChange<S>): Promise<void> | void;
  /**
   * Checks a whole config before it is saved, for rules across fields ("min
   * must be below max"). Return nothing when it is fine, or a message (or a
   * list of issues) to reject the save with a ConfigValidationError.
   */
  validateConfig?(values: ConfigOf<S>): string | readonly Issue[] | null | undefined | void;
  /**
   * Called when one of this plugin's commands, components, events, scoped
   * listeners or timers fails. The framework still logs the error and answers
   * the member; errors thrown here are logged and otherwise ignored.
   */
  onError?(ctx: LifecycleContext<S>, error: unknown, info: PluginErrorInfo): Promise<void> | void;
}

const PLUGIN = Symbol.for(`${FRAMEWORK_NAME}/plugin`);
const COMMAND = Symbol.for(`${FRAMEWORK_NAME}/command`);
const COMPONENT = Symbol.for(`${FRAMEWORK_NAME}/component`);
const CONTEXT_MENU = Symbol.for(`${FRAMEWORK_NAME}/context-menu`);
const EVENTS = Symbol.for(`${FRAMEWORK_NAME}/events`);

/** Adds a non-enumerable marker so the CLI can find standalone definitions. Frozen objects keep working untagged. */
function tag<T extends object>(value: T, key: symbol): T {
  try {
    Object.defineProperty(value, key, { value: true, enumerable: false, configurable: true });
  } catch {
    // A frozen definition cannot carry the marker; the framework itself does not need it.
  }
  return value;
}

function hasTag(value: unknown, key: symbol): boolean {
  return typeof value === "object" && value !== null && (value as Record<symbol, unknown>)[key] === true;
}

/** A checked-in plugin definition, with its schema type erased so plugins of any schema can share a registry. */
export interface Plugin {
  readonly [PLUGIN]: true;
  readonly name: string;
  readonly definition: PluginDefinition;
}

export function isPlugin(value: unknown): value is Plugin {
  return typeof value === "object" && value !== null && (value as Partial<Plugin>)[PLUGIN] === true;
}

/** Tags a definition as a plugin. Validation happens when the registry loads it, so every problem is reported together. */
export function definePlugin<const S extends ConfigSchema = Record<never, never>>(definition: PluginDefinition<S>): Plugin {
  return Object.freeze({ [PLUGIN]: true as const, name: definition.name, definition: definition as unknown as PluginDefinition });
}

/** Identity helpers that give a separately written command or component its config type. */
export function defineCommand<S extends ConfigSchema = Record<never, never>>(definition: CommandDefinition<S>): CommandDefinition<S> {
  return tag(definition, COMMAND);
}

export function defineComponent<S extends ConfigSchema = Record<never, never>>(definition: ComponentDefinition<S>): ComponentDefinition<S> {
  return tag(definition, COMPONENT);
}

const STALE_COMPONENT_FALLBACK = "That button or menu is from an older version and no longer works. Run the command again to get a fresh one.";

/** Define a versioned button handler with `ctx.interaction` narrowed to `ButtonInteraction`. */
export function defineButton<S extends ConfigSchema = Record<never, never>>(definition: ButtonDefinition<S>): ComponentDefinition<S> {
  return defineComponent<S>({
    ...definition,
    async run(ctx) {
      if (typeof ctx.interaction.isButton !== "function" || !ctx.interaction.isButton()) {
        ctx.log.warn(`Button handler ${ctx.plugin}/${definition.name} was called by a non-button interaction.`);
        await ctx.replyPrivately(STALE_COMPONENT_FALLBACK);
        return;
      }
      await definition.run(ctx as ButtonContext<S>);
    },
  });
}

/** Define a versioned select-menu handler with `ctx.interaction` narrowed to `AnySelectMenuInteraction`. */
export function defineSelectMenu<S extends ConfigSchema = Record<never, never>>(definition: SelectMenuDefinition<S>): ComponentDefinition<S> {
  return defineComponent<S>({
    ...definition,
    async run(ctx) {
      if (typeof ctx.interaction.isAnySelectMenu !== "function" || !ctx.interaction.isAnySelectMenu()) {
        ctx.log.warn(`Select menu handler ${ctx.plugin}/${definition.name} was called by a non-select interaction.`);
        await ctx.replyPrivately(STALE_COMPONENT_FALLBACK);
        return;
      }
      await definition.run(ctx as SelectMenuContext<S>);
    },
  });
}

export function defineContextMenu<S extends ConfigSchema = Record<never, never>>(definition: ContextMenuDefinition<S>): ContextMenuDefinition<S> {
  return tag(definition, CONTEXT_MENU);
}

/** Tags a map of client event handlers for `createFramework({ app: { events } })` and `mythical validate`. */
export function defineEvents<S extends ConfigSchema = ConfigSchema>(events: PluginEvents<S>): PluginEvents<S> {
  return tag(events, EVENTS);
}

export function isCommandDefinition(value: unknown): value is CommandDefinition {
  return hasTag(value, COMMAND);
}

export function isComponentDefinition(value: unknown): value is ComponentDefinition {
  return hasTag(value, COMPONENT);
}

export function isContextMenuDefinition(value: unknown): value is ContextMenuDefinition {
  return hasTag(value, CONTEXT_MENU);
}

export function isEventsDefinition(value: unknown): value is PluginEvents {
  return hasTag(value, EVENTS);
}
