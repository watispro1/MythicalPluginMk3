import type { AutocompleteInteraction, ChatInputCommandInteraction, Client, Interaction, SlashCommandBuilder } from "discord.js";
import { encodeCustomId, parseCustomId } from "../customId";
import { CooldownTracker } from "../cooldowns";
import { DefinitionError, FrameworkError, type Issue } from "../errors";
import { buildDiagnostics, groupCommandsByCategory, type FrameworkDiagnostics } from "../diagnostics";
import { PERMISSIONS_STORE_KEY, levelValue, memberLevel, permissionOverrideSchema, type PermissionOverrides } from "../permissions";
import { resolveEntry, type PluginRegistry } from "../registry";
import { buildCommand } from "../registration";
import { safeReply } from "../reply";
import { ConfigService } from "../storage/configService";
import { defaultsOf, type ConfigSchema } from "../config/schema";
import type { CommandContext, ComponentContext, ComponentInteraction, FrameworkLogger, Plugin } from "../types";
import { levelAllows, passGates, readOrDefault, type GatePass, type GateRuntime } from "./gates";
import { interactionContext, lifecycleContext } from "./contexts";
import { changedKeys } from "./lifecycle";
import { PluginHost, type HostRuntime, type HotSwapResult, type PluginStatus } from "./host";
import { buildHealth, type FrameworkHealth } from "./health";
import { createScopedLogger } from "../logger";
import { answerFailures, crossFieldIssues, reportPluginError } from "./failures";
import { resolveOptions, type FrameworkOptions, type ResolvedOptions } from "./options";
import { PLUGINS_STORE_KEY, disabledInGuild, effectiveConfig, pluginSwitchSchema } from "./pluginState";
import { exportGuildData, type GuildDataExport } from "./guildData";

/** One running instance: the plugins, their config, and the dispatch for commands, components and events. */
export class Framework implements GateRuntime {
  readonly options: ResolvedOptions;
  readonly config: ConfigService;
  readonly cooldowns = new CooldownTracker();
  private readonly host: PluginHost;
  private readonly loggers = new Map<string, FrameworkLogger>();

  constructor(options: FrameworkOptions) {
    this.options = resolveOptions(options);
    this.config = new ConfigService(this.options.store, { ttlMs: this.options.configCacheTtlMs });
    this.host = new PluginHost(this.runtime(), options.plugins, this.options.disabledPlugins, (plugin, error, where) => this.report(plugin, error, where, true));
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

  /** Registration payloads for every plugin command. */
  commandPayloads(): ReturnType<SlashCommandBuilder["toJSON"]>[] {
    return this.registry.allCommands().map((e) => buildCommand(e.command).toJSON());
  }

  /** The lowest level any part of a command needs, before guild overrides. For help pages that list what a member can run. */
  declaredLevel(name: string): number {
    const entry = this.registry.command(name);
    if (!entry) throw new FrameworkError("unknown_command", `No plugin defines /${name}`);
    const own = levelValue(entry.command.level);
    const subs = entry.command.subcommands ?? [];
    return subs.length ? Math.min(...subs.map((s) => levelValue(s.level ?? entry.command.level))) : own;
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

  /** The logger a plugin's contexts get: the host logger scoped to the plugin. */
  pluginLogger(name: string): FrameworkLogger {
    let log = this.loggers.get(name);
    if (!log) this.loggers.set(name, (log = createScopedLogger(this.options.logger, name)));
    return log;
  }

  /**
   * Turn a plugin off for the whole bot, without a restart: its event
   * listeners come off, its commands and components answer with the
   * pluginDisabled message, then onDisable runs. Refused while an enabled
   * plugin depends on it. Returns false when it was already off.
   */
  async disablePlugin(name: string): Promise<boolean> {
    return this.host.disable(this.mustGet(name));
  }

  /** Turn a plugin back on: listeners return if the framework is attached, then onEnable runs. Returns false when it was already on. */
  async enablePlugin(name: string): Promise<boolean> {
    return this.host.enable(this.mustGet(name));
  }

  /** Add a plugin at runtime: checked against the others, then onLoad/onReady as the framework already ran them, and its listeners go on. */
  async loadPlugin(plugin: unknown): Promise<HotSwapResult> {
    return this.host.add(plugin);
  }

  /** Remove a plugin at runtime: listeners off, handlers drained, onUnload, scoped resources released. Refused while another plugin needs it. */
  async unloadPlugin(name: string): Promise<HotSwapResult> {
    return this.host.remove(this.mustGet(name));
  }

  /**
   * Hot reload: swap a plugin for a new version (same name), or restart it.
   * Its dependents go down first and come back after it. A broken replacement
   * throws DefinitionError before anything is torn down.
   */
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
    return exportGuildData(this, guildId);
  }

  /**
   * Run a slash command this framework owns. Returns false when it doesn't own
   * the command. Handler errors are rethrown (after the cooldown is given back)
   * so a host with its own error reporting can handle them.
   */
  async runCommand(interaction: ChatInputCommandInteraction): Promise<boolean> {
    const sub = interaction.options.getSubcommand(false);
    const resolved = this.registry.resolve(interaction.commandName, sub);
    if (!resolved) return false;
    const gated = resolved.subcommand ?? resolved.command;
    const pass = await passGates(this, {
      interaction,
      plugin: resolved.plugin,
      path: resolved.path,
      label: `/${resolved.path}`,
      level: gated.level ?? (resolved.subcommand ? resolved.command.level : undefined),
      cooldown: gated.cooldown ?? (resolved.subcommand ? resolved.command.cooldown : undefined),
      premiumOnly: gated.premiumOnly ?? resolved.command.premiumOnly,
      guildOnly: resolved.command.guildOnly,
    });
    if (!pass) return true;
    const ctx: CommandContext = { ...interactionContext(this.runtime(), resolved.plugin, interaction, pass), interaction, commandPath: resolved.path };
    const run = resolved.subcommand ? resolved.subcommand.run.bind(resolved.subcommand) : resolved.command.run?.bind(resolved.command);
    await this.guarded(resolved.plugin, `command /${resolved.path}`, pass, () => (run ? run(ctx) : Promise.resolve()));
    return true;
  }

  /**
   * Run the component a customId points at. Returns false for ids without this
   * framework's prefix. A known prefix with an unknown handler or an
   * unaccepted version gets the stale-component reply.
   */
  async runComponent(interaction: ComponentInteraction): Promise<boolean> {
    const parsed = parseCustomId(this.options.customIdPrefix, interaction.customId);
    if (!parsed) {
      if (!this.ownsCustomId(interaction.customId)) return false;
      await safeReply(interaction, this.options.messages.staleComponent());
      return true;
    }
    const entry = this.registry.component(parsed.plugin, parsed.handler);
    const component = entry?.component;
    if (!entry || !component || (parsed.version !== component.version && !(component.accepts ?? []).includes(parsed.version))) {
      this.options.logger.debug(`Stale component ${interaction.customId}`);
      await safeReply(interaction, this.options.messages.staleComponent());
      return true;
    }
    const ownerId = component.ownerArg === undefined ? null : (parsed.args[component.ownerArg] ?? "");
    const pass = await passGates(this, {
      interaction,
      plugin: entry.plugin,
      path: `${entry.plugin.name}/${component.name}`,
      label: component.label ?? entry.plugin.name,
      level: component.level,
      cooldown: component.cooldown,
      premiumOnly: component.premiumOnly,
      ownerId,
    });
    if (!pass) return true;
    const ctx: ComponentContext = { ...interactionContext(this.runtime(), entry.plugin, interaction, pass), interaction, args: parsed.args, version: parsed.version };
    await this.guarded(entry.plugin, `component ${entry.plugin.name}/${component.name}`, pass, () => component.run(ctx));
    return true;
  }

  /** runCommand with the framework's own error reply, for bots that let the framework answer failures. */
  async handleCommand(interaction: ChatInputCommandInteraction): Promise<boolean> {
    return answerFailures(this.options, interaction, `/${interaction.commandName}`, () => this.runCommand(interaction));
  }

  async handleComponent(interaction: ComponentInteraction): Promise<boolean> {
    return answerFailures(this.options, interaction, interaction.customId, () => this.runComponent(interaction));
  }

  /**
   * Answer an autocomplete request for a plugin command. Members below the
   * command's level (overrides included) get no choices, since Discord
   * doesn't know about framework levels and the choices may be restricted.
   */
  async autocomplete(interaction: AutocompleteInteraction): Promise<boolean> {
    const entry = this.registry.command(interaction.commandName);
    if (!entry?.command.autocomplete) return false;
    // The entry is looked up once; the subcommand is picked from it rather than resolved again.
    const resolved = resolveEntry(entry, interaction.options.getSubcommand(false));
    const level = resolved?.subcommand?.level ?? entry.command.level;
    const allowed =
      resolved !== null &&
      !this.host.disabled.has(entry.plugin.name) &&
      !(await readOrDefault(this, `plugin switches for guild ${String(interaction.guildId)}`, () => disabledInGuild(this, entry.plugin, interaction.guildId), false)) &&
      (await levelAllows(this, interaction, resolved.path, level));
    if (!allowed) {
      await interaction.respond([]).catch((error: unknown) => this.options.logger.debug("Autocomplete answer failed:", error));
      return true;
    }
    const schema = entry.plugin.definition.config ?? {};
    const config = await readOrDefault(this, `config for plugin ${entry.plugin.name}`, () => effectiveConfig(this, entry.plugin, interaction.guildId), {
      values: defaultsOf(schema),
      issues: [],
    });
    await entry.command.autocomplete(interaction, { config: config.values });
    return true;
  }

  /** Listen on a client: events of enabled plugins always, and interactions too unless the host routes them itself. */
  attach(client: Client, options: { interactions?: boolean } = {}): void {
    if (this.host.attached) throw new FrameworkError("already_attached", "attach() was already called; call unload() first");
    this.host.attachAll(client);
    if (options.interactions) this.host.scopes.bindRaw(client, "interactionCreate", (interaction: unknown) => void this.onInteraction(interaction as Interaction));
  }

  /**
   * Run onLoad for every plugin not loaded yet, dependencies first. A plugin
   * whose dependency failed is skipped. Calling it again retries the plugins
   * that failed and never runs onLoad twice for one that loaded. Throws
   * LifecycleError naming each plugin that failed or was skipped; a failed
   * plugin's listeners stay off until it loads.
   */
  async load(): Promise<void> {
    await this.host.load();
  }

  /** Run onReady for every plugin that loaded (or every plugin, when load() wasn't used). */
  async ready(client: Client): Promise<void> {
    await this.host.ready(client);
  }

  /**
   * Remove every listener, let running handlers finish (up to drainTimeoutMs),
   * then run onUnload, dependents before the plugins they need, and release
   * what each plugin registered through its context. A plugin whose onLoad
   * failed gets no onUnload, and unload() twice runs it once.
   */
  async unload(): Promise<void> {
    await this.host.unload();
  }

  diagnostics(): FrameworkDiagnostics {
    const { attached, registry, disabled, lifecycleFailures: recentLifecycleFailures } = this.host;
    const pluginStatus = Object.fromEntries(registry.plugins.map((p) => [p.name, this.host.statusOf(p.name)]));
    return buildDiagnostics({ attached, registry, disabled, recentLifecycleFailures, configCacheSize: this.config.cacheSize, activeCooldowns: this.cooldowns.size, pluginStatus });
  }

  /** Per-plugin status, listeners, running handlers and errors, plus an overall ok. See formatHealth() for a text version. */
  health(): FrameworkHealth {
    return buildHealth(this.host);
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
    });
  }

  private report(plugin: Plugin, error: unknown, where: string, log: boolean): void {
    reportPluginError(this.options, this.host.scopes, plugin, error, where, log, () => lifecycleContext(this.runtime(), plugin));
  }

  private async onInteraction(interaction: Interaction): Promise<void> {
    if (interaction.isChatInputCommand()) await this.handleCommand(interaction);
    else if (interaction.isAutocomplete()) await this.autocomplete(interaction).catch((e: unknown) => this.options.logger.warn("Autocomplete failed:", e));
    else if (interaction.isButton() || interaction.isAnySelectMenu() || interaction.isModalSubmit()) await this.handleComponent(interaction);
  }

  private async guarded(plugin: Plugin, where: string, pass: GatePass, run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (error) {
      pass.release();
      // The caller (or answerFailures) logs it; here it is only counted and handed to onError.
      this.report(plugin, error, where, false);
      throw error;
    }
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

export function createFramework(options: FrameworkOptions): Framework {
  return new Framework(options);
}
