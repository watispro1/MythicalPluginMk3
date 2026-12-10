import type { AutocompleteInteraction, ChatInputCommandInteraction, Client, ClientEvents, Interaction, SlashCommandBuilder } from "discord.js";
import { encodeCustomId, parseCustomId } from "../customId";
import { CooldownTracker } from "../cooldowns";
import { DefinitionError, FrameworkError, type Issue } from "../errors";
import { buildDiagnostics, groupCommandsByCategory, recordLifecycleFailure, type FrameworkDiagnostics, type LifecycleFailureRecord } from "../diagnostics";
import { PERMISSIONS_STORE_KEY, levelValue, memberLevel, permissionOverrideSchema, type PermissionOverrides } from "../permissions";
import { PluginRegistry, resolveEntry } from "../registry";
import { buildCommand } from "../registration";
import { safeReply, type Repliable } from "../reply";
import { ConfigService } from "../storage/configService";
import { defaultsOf, type ConfigSchema } from "../config/schema";
import type { CommandContext, ComponentContext, ComponentInteraction, EventContext, Plugin } from "../types";
import { levelAllows, passGates, readOrDefault, type GatePass, type GateRuntime } from "./gates";
import { eventContext, interactionContext, lifecycleContext } from "./contexts";
import { changedKeys, runStage } from "./lifecycle";
import { resolveOptions, type FrameworkOptions, type ResolvedOptions } from "./options";
import { PLUGINS_STORE_KEY, disabledInGuild, effectiveConfig, pluginSwitchSchema } from "./pluginState";
import { exportGuildData, type GuildDataExport } from "./guildData";

/** One listener on the client: a plugin's event handler, or the interaction router (plugin null). */
type Listener = { plugin: string | null; event: keyof ClientEvents; fn: (...args: unknown[]) => void };

/** One running instance: the plugins, their config, and the dispatch for commands, components and events. */
export class Framework implements GateRuntime {
  readonly options: ResolvedOptions;
  readonly registry: PluginRegistry;
  readonly config: ConfigService;
  readonly cooldowns = new CooldownTracker();
  private listeners: Listener[] = [];
  private client: Client | null = null;
  private attached = false;
  private readonly disabled: Set<string>;
  private readonly lifecycleFailures: LifecycleFailureRecord[] = [];

  constructor(options: FrameworkOptions) {
    this.options = resolveOptions(options);
    this.registry = new PluginRegistry(options.plugins, { reservedCommands: this.options.reservedCommands });
    this.config = new ConfigService(this.options.store, { ttlMs: this.options.configCacheTtlMs });
    this.disabled = new Set(this.options.disabledPlugins);
    const issues: Issue[] = [];
    for (const name of this.disabled) {
      if (!this.registry.get(name)) issues.push({ path: "disabledPlugins", message: `no plugin named "${name}"` });
      for (const dependent of this.registry.dependents(name)) {
        if (!this.disabled.has(dependent)) issues.push({ path: "disabledPlugins", message: `plugin ${dependent} depends on ${name}, so it has to start turned off too` });
      }
    }
    if (issues.length) throw new DefinitionError("Framework options are invalid", issues);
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
    return !this.disabled.has(this.mustGet(name).name);
  }

  /**
   * Turn a plugin off for the whole bot, without a restart: its event
   * listeners come off, its commands and components answer with the
   * pluginDisabled message, then onDisable runs. Refused while an enabled
   * plugin depends on it. Returns false when it was already off.
   */
  async disablePlugin(name: string): Promise<boolean> {
    const plugin = this.mustGet(name);
    if (this.disabled.has(plugin.name)) return false;
    const users = this.registry.dependents(plugin.name).filter((d) => !this.disabled.has(d));
    if (users.length) throw new FrameworkError("plugin_in_use", `Plugin ${plugin.name} can't be turned off while ${users.join(", ")} depend${users.length === 1 ? "s" : ""} on it`);
    this.disabled.add(plugin.name);
    this.detach((l) => l.plugin === plugin.name);
    await runStage([plugin], "onDisable", (p) => p.definition.onDisable?.(lifecycleContext(this, p)), { skipDependents: false });
    return true;
  }

  /** Turn a plugin back on: listeners return if the framework is attached, then onEnable runs. Returns false when it was already on. */
  async enablePlugin(name: string): Promise<boolean> {
    const plugin = this.mustGet(name);
    if (!this.disabled.has(plugin.name)) return false;
    const off = this.registry.dependencies(plugin.name).filter((d) => this.disabled.has(d));
    if (off.length) throw new FrameworkError("dependency_disabled", `Plugin ${plugin.name} needs ${off.join(", ")}, which ${off.length === 1 ? "is" : "are"} turned off`);
    this.disabled.delete(plugin.name);
    if (this.attached && this.client) this.attachEvents(plugin, this.client);
    await runStage([plugin], "onEnable", (p) => p.definition.onEnable?.(lifecycleContext(this, p)), { skipDependents: false });
    return true;
  }

  /** Whether a plugin is on in a guild: on bot-wide and not turned off there. */
  async pluginEnabledIn(plugin: string, guildId: string | null): Promise<boolean> {
    const p = this.mustGet(plugin);
    return !this.disabled.has(p.name) && !(await disabledInGuild(this, p, guildId));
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
    const ctx: CommandContext = { ...interactionContext(this, resolved.plugin, interaction, pass), interaction, commandPath: resolved.path };
    const run = resolved.subcommand ? resolved.subcommand.run.bind(resolved.subcommand) : resolved.command.run?.bind(resolved.command);
    await this.guarded(pass, () => (run ? run(ctx) : Promise.resolve()));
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
    const ctx: ComponentContext = { ...interactionContext(this, entry.plugin, interaction, pass), interaction, args: parsed.args, version: parsed.version };
    await this.guarded(pass, () => component.run(ctx));
    return true;
  }

  /** runCommand with the framework's own error reply, for bots that let the framework answer failures. */
  async handleCommand(interaction: ChatInputCommandInteraction): Promise<boolean> {
    return this.answerFailures(interaction, `/${interaction.commandName}`, () => this.runCommand(interaction));
  }

  async handleComponent(interaction: ComponentInteraction): Promise<boolean> {
    return this.answerFailures(interaction, interaction.customId, () => this.runComponent(interaction));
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
      !this.disabled.has(entry.plugin.name) &&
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
    if (this.attached) throw new FrameworkError("already_attached", "attach() was already called; call unload() first");
    this.attached = true;
    this.client = client;
    for (const plugin of this.registry.plugins) if (!this.disabled.has(plugin.name)) this.attachEvents(plugin, client);
    if (options.interactions) {
      const fn = (interaction: unknown): void => void this.onInteraction(interaction as Interaction);
      client.on("interactionCreate", fn);
      this.listeners.push({ plugin: null, event: "interactionCreate", fn });
    }
  }

  /**
   * Run every plugin's onLoad, dependencies first. A plugin whose dependency
   * failed is skipped. Throws LifecycleError naming each plugin that failed or
   * was skipped.
   */
  async load(): Promise<void> {
    await this.runTracked("onLoad", () => runStage(this.registry.plugins, "onLoad", (p) => p.definition.onLoad?.(lifecycleContext(this, p)), { skipDependents: true }));
  }

  async ready(client: Client): Promise<void> {
    this.client = client;
    await this.runTracked("onReady", () => runStage(this.registry.plugins, "onReady", (p) => p.definition.onReady?.(eventContext(this, p, client)), { skipDependents: true }));
  }

  /** Remove every listener, then run every onUnload, dependents before the plugins they need. */
  async unload(): Promise<void> {
    this.detach(() => true);
    this.attached = false;
    await this.runTracked("onUnload", () => runStage([...this.registry.plugins].reverse(), "onUnload", (p) => p.definition.onUnload?.(lifecycleContext(this, p)), { skipDependents: false }));
  }

  diagnostics(): FrameworkDiagnostics {
    const { attached, registry, disabled, lifecycleFailures: recentLifecycleFailures } = this;
    return buildDiagnostics({ attached, registry, disabled, recentLifecycleFailures, configCacheSize: this.config.cacheSize, activeCooldowns: this.cooldowns.size });
  }

  commandsByCategory() { return groupCommandsByCategory(this.registry); }

  private async runTracked(stage: string, fn: () => Promise<void>): Promise<void> {
    try { await fn(); } catch (error) { recordLifecycleFailure(this.lifecycleFailures, stage, error); throw error; }
  }

  private attachEvents(plugin: Plugin, client: Client): void {
    for (const [event, handler] of Object.entries(plugin.definition.events ?? {})) {
      if (typeof handler !== "function") continue;
      const ctx = eventContext(this, plugin, client);
      const fn = (...args: unknown[]): void => {
        Promise.resolve()
          .then(() => (handler as (c: EventContext, ...a: unknown[]) => unknown)(ctx, ...args))
          .catch((error: unknown) => this.options.logger.error(`Plugin ${plugin.name} failed handling ${event}:`, error));
      };
      client.on(event, fn);
      this.listeners.push({ plugin: plugin.name, event: event as keyof ClientEvents, fn });
    }
  }

  private detach(which: (listener: Listener) => boolean): void {
    const client = this.client;
    this.listeners = this.listeners.filter((l) => {
      if (!which(l)) return true;
      client?.off(l.event, l.fn);
      return false;
    });
  }

  private async onInteraction(interaction: Interaction): Promise<void> {
    if (interaction.isChatInputCommand()) await this.handleCommand(interaction);
    else if (interaction.isAutocomplete()) await this.autocomplete(interaction).catch((e: unknown) => this.options.logger.warn("Autocomplete failed:", e));
    else if (interaction.isButton() || interaction.isAnySelectMenu() || interaction.isModalSubmit()) await this.handleComponent(interaction);
  }

  private async guarded(pass: GatePass, run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (error) {
      pass.release();
      throw error;
    }
  }

  private async answerFailures(interaction: Repliable, where: string, run: () => Promise<boolean>): Promise<boolean> {
    try {
      return await run();
    } catch (error) {
      const errorId = this.options.newErrorId();
      this.options.logger.error(`[${errorId}] ${where} failed:`, error);
      this.reportError(error, errorId, where);
      await safeReply(interaction, this.options.messages.failed(errorId));
      return true;
    }
  }

  /** Call the host's onError without letting a hook that throws (or rejects) stop the member's error reply. */
  private reportError(error: unknown, errorId: string, where: string): void {
    const hook = this.options.onError;
    if (!hook) return;
    const failed = (hookError: unknown): void => this.options.logger.error(`[${errorId}] onError hook failed:`, hookError);
    try {
      const result: unknown = hook(error, { errorId, where });
      if (result instanceof Promise) result.catch(failed);
    } catch (hookError) {
      failed(hookError);
    }
  }

  private async saveConfig(plugin: Plugin, guildId: string, patch: Readonly<Record<string, unknown>>): Promise<Readonly<Record<string, unknown>>> {
    const schema: ConfigSchema = plugin.definition.config ?? {};
    const { values, previous } = await this.config.update(guildId, plugin.name, schema, patch);
    const changed = changedKeys(previous, values);
    const def = plugin.definition;
    if (def.onConfigChange && changed.length) {
      try {
        await def.onConfigChange(lifecycleContext(this, plugin), { guildId, values, previous, changed });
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
