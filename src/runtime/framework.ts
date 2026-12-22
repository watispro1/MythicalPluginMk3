import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  Client,
  ContextMenuCommandBuilder,
  ContextMenuCommandInteraction,
  Interaction,
  Message,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
  RESTPostAPIContextMenuApplicationCommandsJSONBody,
  SlashCommandBuilder,
} from "discord.js";
import { encodeCustomId } from "../customId";
import { CooldownTracker } from "../cooldowns";
import { DefinitionError, FrameworkError, type Issue } from "../errors";
import { buildDiagnostics, groupCommandsByCategory, type FrameworkDiagnostics } from "../diagnostics";
import { PERMISSIONS_STORE_KEY, levelValue, memberLevel, permissionOverrideSchema, type PermissionOverrides } from "../permissions";
import type { PluginRegistry } from "../registry";
import { buildCommand, buildContextMenu } from "../registration";
import { eventKeyName, type EventKey, type PluginEventHandler } from "../events";
import { servicePluginName, type ServiceKey } from "../services";
import { ConfigService } from "../storage/configService";
import type { ConfigSchema } from "../config/schema";
import type { ComponentInteraction, ContextMenuKind, FrameworkLogger, Plugin } from "../types";
import type { GateRuntime } from "./gates";
import { lifecycleContext } from "./contexts";
import { dispatchAutocomplete, dispatchCommand, dispatchComponent, dispatchContextMenu, dispatchMessage, handleMessage as handleMessageWithReply, type DispatchRuntime } from "./dispatch";
import { changedKeys } from "./lifecycle";
import { PluginHost, type HostRuntime, type HotSwapResult, type PluginStatus } from "./host";
import { buildHealth, type FrameworkHealth } from "./health";
import { MetricsTracker, type FrameworkMetrics } from "./metrics";
import { createScopedLogger } from "../logger";
import { answerFailures, crossFieldIssues, reportPluginError } from "./failures";
import { resolveOptions, type FrameworkOptions, type ResolvedOptions } from "./options";
import { PLUGINS_STORE_KEY, disabledInGuild, effectiveConfig, pluginSwitchSchema } from "./pluginState";
import { exportGuildData, type GuildDataExport } from "./guildData";
import { buildAppPlugin } from "../app";

/** One running instance: the app's standalone handlers, the plugins, their config, and the dispatch for commands, components and events. */
export class Framework implements GateRuntime {
  readonly options: ResolvedOptions;
  readonly config: ConfigService;
  readonly cooldowns = new CooldownTracker();
  private readonly host: PluginHost;
  private readonly metricsTracker = new MetricsTracker();
  private readonly loggers = new Map<string, FrameworkLogger>();

  constructor(options: FrameworkOptions) {
    this.options = resolveOptions(options);
    this.config = new ConfigService(this.options.store, { ttlMs: this.options.configCacheTtlMs });
    const plugins = [...(options.plugins ?? [])];
    const app = buildAppPlugin(options.app, plugins);
    if (app) plugins.push(app);
    this.host = new PluginHost(this.runtime(), plugins, this.options.disabledPlugins, (plugin, error, where) => this.report(plugin, error, where, true));
    const issues: Issue[] = [];
    for (const name of this.host.disabled) {
      if (!this.registry.get(name)) issues.push({ path: "disabledPlugins", message: `no plugin named "${name}"` });
      for (const dependent of this.registry.dependents(name)) {
        if (!this.host.disabled.has(dependent)) issues.push({ path: "disabledPlugins", message: `plugin ${dependent} depends on ${name}, so it has to start turned off too` });
      }
    }
    if (issues.length) throw new DefinitionError("Framework options are invalid", issues);
  }

  /** The current plugins and their commands and components. A new registry replaces it when plugins are loaded, unloaded or reloaded at runtime. */
  get registry(): PluginRegistry {
    return this.host.registry;
  }

  /** The builder for one of this framework's commands (for hosts that register through their own loader). */
  commandBuilder(name: string): SlashCommandBuilder {
    const entry = this.registry.command(name);
    if (!entry) throw new FrameworkError("unknown_command", `No plugin defines /${name}`);
    return buildCommand(entry.command);
  }

  /** The builder for one of this framework's user or message context menus. */
  contextMenuBuilder(kind: ContextMenuKind, name: string): ContextMenuCommandBuilder {
    const entry = this.registry.contextMenu(kind, name);
    if (!entry) throw new FrameworkError("unknown_command", `No plugin defines ${kind} context menu "${name}"`);
    return buildContextMenu(entry.contextMenu);
  }

  /** Registration payloads for every plugin slash command. */
  commandPayloads(): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
    return this.registry.allCommands().map((e) => buildCommand(e.command).toJSON());
  }

  /** Registration payloads for every plugin user or message context menu command. */
  contextMenuPayloads(): RESTPostAPIContextMenuApplicationCommandsJSONBody[] {
    return this.registry.allContextMenus().map((e) => buildContextMenu(e.contextMenu).toJSON());
  }

  /** Registration payloads for every plugin slash command and context menu combined. */
  allCommandPayloads(): (RESTPostAPIChatInputApplicationCommandsJSONBody | RESTPostAPIContextMenuApplicationCommandsJSONBody)[] {
    return [...this.commandPayloads(), ...this.contextMenuPayloads()];
  }

  /** The lowest level any part of a command needs, before guild overrides. For help pages that list what a member can run. */
  declaredLevel(name: string): number {
    const entry = this.registry.command(name);
    if (!entry) throw new FrameworkError("unknown_command", `No plugin defines /${name}`);
    const own = levelValue(entry.command.level);
    const levels: number[] = [];
    for (const s of entry.command.subcommands ?? []) levels.push(levelValue(s.level ?? entry.command.level));
    for (const g of entry.command.subcommandGroups ?? []) {
      for (const s of g.subcommands) levels.push(levelValue(s.level ?? g.level ?? entry.command.level));
    }
    return levels.length ? Math.min(...levels) : own;
  }

  /** A member's level from Discord permissions alone (no overrides, not the guild owner). */
  levelFromPermissions(permissions: bigint | null): number {
    return memberLevel({ userId: "", roleIds: [], permissions, isGuildOwner: false }, undefined, this.options.levelRules);
  }

  ownsCustomId(customId: string): boolean {
    return customId.startsWith(`${this.options.customIdPrefix}:`);
  }

  /** A customId for a plugin's component at its current version. Throws for an unknown component. */
  customId(plugin: string, handler: string, ...args: string[]): string {
    const entry = this.registry.component(plugin, handler);
    if (!entry) throw new FrameworkError("unknown_component", `Plugin ${plugin} has no component "${handler}"`);
    return encodeCustomId(this.options.customIdPrefix, plugin, handler, entry.component.version, args);
  }

  /** A guild's config for a plugin as its handlers see it (overrideConfig applied). */
  async pluginConfig(plugin: string, guildId: string | null): Promise<Readonly<Record<string, unknown>>> {
    return (await effectiveConfig(this, this.mustGet(plugin), guildId)).values;
  }

  /** Save part of a guild's config and run the plugin's onConfigChange. Returns what was saved, before overrideConfig. */
  async setPluginConfig(plugin: string, guildId: string, patch: Readonly<Record<string, unknown>>): Promise<Readonly<Record<string, unknown>>> {
    return this.saveConfig(this.mustGet(plugin), guildId, patch);
  }

  isPluginEnabled(name: string): boolean {
    return !this.host.disabled.has(this.mustGet(name).name);
  }

  /** A plugin's lifecycle status: registered, loaded, failed or unloaded. */
  pluginStatus(name: string): PluginStatus {
    return this.host.statusOf(this.mustGet(name).name);
  }

  /** Read a service exposed by a loaded plugin via provides(), or undefined when unavailable. */
  service<T = unknown>(key: ServiceKey<T> | string): T | undefined {
    return this.host.serviceOf(servicePluginName(key)) as T | undefined;
  }

  /** Like service(), but throws FrameworkError("service_unavailable") when the service is not available. */
  requireService<T = unknown>(key: ServiceKey<T> | string): T {
    const plugin = servicePluginName(key);
    const value = this.host.serviceOf(plugin);
    if (value === undefined) throw new FrameworkError("service_unavailable", `Service from plugin "${plugin}" is not available`);
    return value as T;
  }

  /** Emit a typed inter-plugin event to all active subscribers. Returns how many handlers ran. */
  async emitEvent<T>(key: EventKey<T> | string, payload: T): Promise<number> {
    return this.host.eventBus.emit(eventKeyName(key), payload, (plugin) => this.host.canReceiveEvents(plugin));
  }

  /** Subscribe to a typed inter-plugin event from host code. Returns an unsubscribe function. */
  onEvent<T>(key: EventKey<T> | string, handler: PluginEventHandler<T>): () => void {
    return this.host.eventBus.on(eventKeyName(key), handler as PluginEventHandler<unknown>, {
      onError: (error) => this.options.logger.error(`Host event handler for "${eventKeyName(key)}" failed:`, error),
    });
  }

  /** The logger a plugin's contexts get: the host logger scoped to the plugin. */
  pluginLogger(name: string): FrameworkLogger {
    let log = this.loggers.get(name);
    if (!log) this.loggers.set(name, (log = createScopedLogger(this.options.logger, name)));
    return log;
  }

  /** Turn a plugin off for the whole bot without a restart; refused while an enabled plugin depends on it. */
  async disablePlugin(name: string): Promise<boolean> {
    return this.host.disable(this.mustGet(name));
  }

  /** Turn a plugin back on and run onEnable. Returns false when it was already on. */
  async enablePlugin(name: string): Promise<boolean> {
    return this.host.enable(this.mustGet(name));
  }

  /** Add a plugin at runtime. */
  async loadPlugin(plugin: unknown): Promise<HotSwapResult> {
    return this.host.add(plugin);
  }

  /** Remove a plugin at runtime. Refused while another plugin depends on it. */
  async unloadPlugin(name: string): Promise<HotSwapResult> {
    return this.host.remove(this.mustGet(name));
  }

  /** Hot reload: swap a plugin for a new version (same name) or restart it; dependents reload around it. */
  async reloadPlugin(name: string, replacement?: unknown): Promise<HotSwapResult> {
    return this.host.reload(this.mustGet(name), replacement);
  }

  /** Resolves when no plugin event handler, scoped listener or timer is running (or after `timeoutMs`). True when idle. */
  async idle(timeoutMs?: number): Promise<boolean> {
    return this.host.scopes.idle(undefined, timeoutMs);
  }

  /** Whether a plugin is on in a guild: on bot-wide and not turned off there. */
  async pluginEnabledIn(plugin: string, guildId: string | null): Promise<boolean> {
    const p = this.mustGet(plugin);
    return !this.host.disabled.has(p.name) && !(await disabledInGuild(this, p, guildId));
  }

  /** The plugins a guild turned off. */
  async disabledPluginsIn(guildId: string): Promise<readonly string[]> {
    return (await this.config.get(guildId, PLUGINS_STORE_KEY, pluginSwitchSchema)).values.disabled;
  }

  /** Turn a plugin off or back on in one guild. Throws for a plugin with canDisable: false. */
  async setPluginEnabledIn(plugin: string, guildId: string, enabled: boolean): Promise<readonly string[]> {
    const p = this.mustGet(plugin);
    if (!enabled && p.definition.canDisable === false) throw new FrameworkError("cannot_disable", `Plugin ${p.name} can't be turned off in a guild`);
    const saved = await this.config.update(guildId, PLUGINS_STORE_KEY, pluginSwitchSchema, (current) => {
      const others = current.disabled.filter((n) => n !== p.name);
      return { disabled: enabled ? others : [...others, p.name] };
    });
    return saved.values.disabled;
  }

  async permissionOverrides(guildId: string): Promise<PermissionOverrides> {
    return (await this.config.get(guildId, PERMISSIONS_STORE_KEY, permissionOverrideSchema)).values;
  }

  async setPermissionOverrides(guildId: string, patch: Partial<PermissionOverrides>): Promise<PermissionOverrides> {
    return this.config.set(guildId, PERMISSIONS_STORE_KEY, permissionOverrideSchema, patch);
  }

  /** Everything stored for a guild (plugin configs, permission overrides, plugin switches), as saved. */
  async exportGuildData(guildId: string): Promise<GuildDataExport> {
    return exportGuildData(this, guildId, this.options.now);
  }

  /** Run a slash command this framework owns. Returns false if unowned; rethrows handler errors after releasing cooldown. */
  runCommand(interaction: ChatInputCommandInteraction): Promise<boolean> { return dispatchCommand(this.dispatcher(), interaction); }

  /** Run a user or message context menu command this framework owns. */
  runContextMenu(interaction: ContextMenuCommandInteraction): Promise<boolean> { return dispatchContextMenu(this.dispatcher(), interaction); }

  /** Run the component a customId points at. Returns false for ids without this framework's prefix. */
  runComponent(interaction: ComponentInteraction): Promise<boolean> { return dispatchComponent(this.dispatcher(), interaction); }

  /** runCommand with the framework's own error reply. */
  handleCommand(interaction: ChatInputCommandInteraction): Promise<boolean> {
    return answerFailures(this.options, interaction, `/${interaction.commandName}`, () => this.runCommand(interaction));
  }

  handleContextMenu(interaction: ContextMenuCommandInteraction): Promise<boolean> {
    return answerFailures(this.options, interaction, interaction.commandName, () => this.runContextMenu(interaction));
  }

  handleComponent(interaction: ComponentInteraction): Promise<boolean> {
    return answerFailures(this.options, interaction, interaction.customId, () => this.runComponent(interaction));
  }

  /** Answer an autocomplete request for a plugin command (members below required level get no choices). */
  autocomplete(interaction: AutocompleteInteraction): Promise<boolean> { return dispatchAutocomplete(this.dispatcher(), interaction); }

  /** Run a text (prefix) command on a message. Returns false when the message is not one of this framework's commands. */
  runMessage(message: Message): Promise<boolean> { return dispatchMessage(this.dispatcher(), message); }

  /** runMessage with the framework's own error reply. */
  handleMessage(message: Message): Promise<boolean> { return handleMessageWithReply(this.dispatcher(), message); }

  /** Listen on a client: events of enabled plugins always, and interactions and/or text commands when asked. */
  attach(client: Client, options: { interactions?: boolean; messages?: boolean } = {}): void {
    if (this.host.attached) throw new FrameworkError("already_attached", "attach() was already called; call unload() first");
    this.host.attachAll(client);
    if (options.interactions) this.host.scopes.bindRaw(client, "interactionCreate", (interaction: unknown) => void this.onInteraction(interaction as Interaction));
    if (options.messages) this.host.scopes.bindRaw(client, "messageCreate", (message: unknown) => void this.handleMessage(message as Message));
  }

  /** Run onLoad for every plugin not loaded yet, dependencies first; retries failed plugins and throws LifecycleError on failures. */
  load(): Promise<void> { return this.host.load(); }

  /** Run onReady for every plugin that loaded (or every plugin, when load() wasn't used). */
  ready(client: Client): Promise<void> { return this.host.ready(client); }

  /** Detach listeners, drain running handlers (up to drainTimeoutMs), run onUnload dependents-first, and release scoped resources. */
  unload(): Promise<void> { return this.host.unload(); }

  diagnostics(): FrameworkDiagnostics {
    const { attached, registry, disabled, lifecycleFailures: recentLifecycleFailures } = this.host;
    const pluginStatus = Object.fromEntries(registry.plugins.map((p) => [p.name, this.host.statusOf(p.name)]));
    return buildDiagnostics({ attached, registry, disabled, recentLifecycleFailures, configCacheSize: this.config.cacheSize, activeCooldowns: this.cooldowns.size, pluginStatus });
  }

  /** Per-plugin status, listeners, running handlers and errors, plus an overall ok. See formatHealth() for a text version. */
  health(): FrameworkHealth {
    return buildHealth(this.host);
  }

  /** Per-handler invocation counts, error counts and latency stats. See formatMetrics() for a text version. */
  metrics(): FrameworkMetrics {
    return this.metricsTracker.snapshot();
  }

  /** Clear recorded invocation metrics. */
  resetMetrics(): void {
    this.metricsTracker.reset();
  }

  commandsByCategory() { return groupCommandsByCategory(this.registry); }

  /** What the contexts and the plugin host call back into. */
  private rt: HostRuntime | null = null;
  private runtime(): HostRuntime {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const fw = this;
    return (this.rt ??= {
      get options() { return fw.options; },
      get cooldowns() { return fw.cooldowns; },
      get scopes() { return fw.host.scopes; },
      customId: (plugin, handler, ...args) => fw.customId(plugin, handler, ...args),
      pluginConfig: (plugin, guildId) => fw.pluginConfig(plugin, guildId),
      setPluginConfig: (plugin, guildId, patch) => fw.setPluginConfig(plugin, guildId, patch),
      pluginEnabledIn: (plugin, guildId) => fw.pluginEnabledIn(plugin, guildId),
      pluginLogger: (plugin) => fw.pluginLogger(plugin),
      service: (key) => fw.service(key),
      requireService: (key) => fw.requireService(key),
      emitEvent: (key, payload) => fw.emitEvent(key, payload),
      onPluginEvent: (plugin, key, handler) =>
        fw.host.eventBus.on(eventKeyName(key), handler as PluginEventHandler<unknown>, {
          plugin: plugin.name,
          onError: (error) => fw.report(plugin, error, `eventBus ${eventKeyName(key)}`, true),
        }),
    });
  }

  private disp: DispatchRuntime | null = null;
  private dispatcher(): DispatchRuntime {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const fw = this;
    const base = this.runtime();
    return (this.disp ??= {
      ...base,
      get options() { return fw.options; },
      get config() { return fw.config; },
      get cooldowns() { return fw.cooldowns; },
      get scopes() { return fw.host.scopes; },
      get registry() { return fw.registry; },
      get metrics() { return fw.metricsTracker; },
      isPluginEnabled: (name) => fw.isPluginEnabled(name),
      ownsCustomId: (customId) => fw.ownsCustomId(customId),
      reportError: (plugin, error, where) => fw.report(plugin, error, where, false),
    });
  }

  private report(plugin: Plugin, error: unknown, where: string, log: boolean): void {
    reportPluginError(this.options, this.host.scopes, plugin, error, where, log, () => lifecycleContext(this.runtime(), plugin));
  }

  private async onInteraction(interaction: Interaction): Promise<void> {
    if (interaction.isChatInputCommand()) await this.handleCommand(interaction);
    else if (interaction.isContextMenuCommand()) await this.handleContextMenu(interaction);
    else if (interaction.isAutocomplete()) await this.autocomplete(interaction).catch((e: unknown) => this.options.logger.warn("Autocomplete failed:", e));
    else if (interaction.isButton() || interaction.isAnySelectMenu() || interaction.isModalSubmit()) await this.handleComponent(interaction);
  }

  private async saveConfig(plugin: Plugin, guildId: string, patch: Readonly<Record<string, unknown>>): Promise<Readonly<Record<string, unknown>>> {
    const schema: ConfigSchema = plugin.definition.config ?? {};
    const { values, previous } = await this.config.update(guildId, plugin.name, schema, patch, { validate: (v) => crossFieldIssues(plugin, v) });
    const changed = changedKeys(previous, values);
    const def = plugin.definition;
    if (def.onConfigChange && changed.length) {
      try {
        await def.onConfigChange(lifecycleContext(this.runtime(), plugin), { guildId, values, previous, changed });
      } catch (error) {
        this.options.logger.error(`Plugin ${plugin.name} failed handling a config change in guild ${guildId}:`, error);
      }
    }
    return values;
  }

  private mustGet(name: string): Plugin {
    const plugin = this.registry.get(name);
    if (!plugin) throw new FrameworkError("unknown_plugin", `No plugin named ${name}`);
    return plugin;
  }
}

export function createFramework<S extends ConfigSchema = ConfigSchema>(options: FrameworkOptions<S>): Framework {
  return new Framework(options as unknown as FrameworkOptions);
}
