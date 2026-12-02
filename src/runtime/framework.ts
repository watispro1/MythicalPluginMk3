import type { AutocompleteInteraction, ChatInputCommandInteraction, Client, ClientEvents, Interaction, SlashCommandBuilder } from "discord.js";
import { encodeCustomId, parseCustomId } from "../customId";
import { CooldownTracker } from "../cooldowns";
import { FrameworkError, LifecycleError } from "../errors";
import { PERMISSIONS_STORE_KEY, levelValue, memberLevel, permissionOverrideSchema, type PermissionOverrides } from "../permissions";
import { PluginRegistry } from "../registry";
import { buildCommand } from "../registration";
import { safeReply, type Repliable } from "../reply";
import { ConfigService } from "../storage/configService";
import { defaultsOf, type ConfigSchema } from "../config/schema";
import type { CommandContext, ComponentContext, ComponentInteraction, EventContext, LifecycleContext, Plugin, PremiumAccess } from "../types";
import { levelAllows, passGates, readOrDefault, type GatePass, type GateRuntime } from "./gates";
import { resolveOptions, type FrameworkOptions, type ResolvedOptions } from "./options";

type Listener = { event: keyof ClientEvents; fn: (...args: unknown[]) => void };

/** One running instance: the plugins, their config, and the dispatch for commands, components and events. */
export class Framework implements GateRuntime {
  readonly options: ResolvedOptions;
  readonly registry: PluginRegistry;
  readonly config: ConfigService;
  readonly cooldowns = new CooldownTracker();
  private listeners: Listener[] = [];
  private client: Client | null = null;

  constructor(options: FrameworkOptions) {
    this.options = resolveOptions(options);
    this.registry = new PluginRegistry(options.plugins);
    this.config = new ConfigService(this.options.store, { ttlMs: this.options.configCacheTtlMs });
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

  async pluginConfig(plugin: string, guildId: string | null): Promise<Readonly<Record<string, unknown>>> {
    const p = this.mustGet(plugin);
    return (await this.config.get(guildId, p.name, p.definition.config ?? {})).values;
  }

  async setPluginConfig(plugin: string, guildId: string, patch: Readonly<Record<string, unknown>>): Promise<Readonly<Record<string, unknown>>> {
    const p = this.mustGet(plugin);
    return this.config.set(guildId, p.name, p.definition.config ?? {}, patch);
  }

  async permissionOverrides(guildId: string): Promise<PermissionOverrides> {
    return (await this.config.get(guildId, PERMISSIONS_STORE_KEY, permissionOverrideSchema)).values;
  }

  async setPermissionOverrides(guildId: string, patch: Partial<PermissionOverrides>): Promise<PermissionOverrides> {
    return this.config.set(guildId, PERMISSIONS_STORE_KEY, permissionOverrideSchema, patch);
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
    const ctx: CommandContext = { ...this.baseContext(resolved.plugin, interaction, pass), interaction, commandPath: resolved.path };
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
    const ctx: ComponentContext = { ...this.baseContext(entry.plugin, interaction, pass), interaction, args: parsed.args, version: parsed.version };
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
    const resolved = this.registry.resolve(interaction.commandName, interaction.options.getSubcommand(false));
    const level = resolved?.subcommand?.level ?? entry.command.level;
    const allowed = resolved !== null && (await levelAllows(this, interaction, resolved.path, level));
    if (!allowed) {
      await interaction.respond([]).catch((error: unknown) => this.options.logger.debug("Autocomplete answer failed:", error));
      return true;
    }
    const schema = entry.plugin.definition.config ?? {};
    const config = await readOrDefault(this, `config for plugin ${entry.plugin.name}`, () => this.config.get(interaction.guildId, entry.plugin.name, schema), {
      values: defaultsOf(schema),
      issues: [],
    });
    await entry.command.autocomplete(interaction, { config: config.values });
    return true;
  }

  /** Listen on a client: plugin events always, and interactions too unless the host routes them itself. */
  attach(client: Client, options: { interactions?: boolean } = {}): void {
    if (this.listeners.length) throw new FrameworkError("already_attached", "attach() was already called; call unload() first");
    this.client = client;
    for (const plugin of this.registry.plugins) {
      for (const [event, handler] of Object.entries(plugin.definition.events ?? {})) {
        if (typeof handler !== "function") continue;
        const ctx = this.eventContext(plugin, client);
        const fn = (...args: unknown[]): void => {
          Promise.resolve()
            .then(() => (handler as (c: EventContext, ...a: unknown[]) => unknown)(ctx, ...args))
            .catch((error: unknown) => this.options.logger.error(`Plugin ${plugin.name} failed handling ${event}:`, error));
        };
        client.on(event, fn);
        this.listeners.push({ event: event as keyof ClientEvents, fn });
      }
    }
    if (options.interactions) {
      const fn = (interaction: unknown): void => void this.onInteraction(interaction as Interaction);
      client.on("interactionCreate", fn);
      this.listeners.push({ event: "interactionCreate", fn });
    }
  }

  /** Run every plugin's onLoad. Throws LifecycleError naming each plugin that failed. */
  async load(): Promise<void> {
    await this.lifecycle("onLoad", (p) => p.definition.onLoad?.(this.lifecycleContext(p)));
  }

  async ready(client: Client): Promise<void> {
    this.client = client;
    await this.lifecycle("onReady", (p) => p.definition.onReady?.(this.eventContext(p, client)));
  }

  /** Remove listeners, then run every onUnload. */
  async unload(): Promise<void> {
    if (this.client) for (const l of this.listeners) this.client.off(l.event, l.fn);
    this.listeners = [];
    await this.lifecycle("onUnload", (p) => p.definition.onUnload?.(this.lifecycleContext(p)));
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
      this.options.onError?.(error, { errorId, where });
      await safeReply(interaction, this.options.messages.failed(errorId));
      return true;
    }
  }

  private premiumAccess(guildId: string | null): PremiumAccess {
    const hooks = this.options.premium;
    return {
      isPremium: async () => (guildId && hooks ? hooks.isPremium(guildId) : false),
      limit: async (key, free) => (guildId && hooks?.limit ? hooks.limit(guildId, key, free) : free),
    };
  }

  private baseContext(plugin: Plugin, interaction: ComponentInteraction | ChatInputCommandInteraction, pass: GatePass) {
    return {
      plugin: plugin.name,
      guildId: interaction.guildId,
      userId: interaction.user.id,
      config: pass.config.values,
      configIssues: pass.config.issues,
      level: pass.level,
      branding: this.options.branding,
      premium: this.premiumAccess(interaction.guildId),
      log: this.options.logger,
      customId: (handler: string, ...args: string[]) => this.customId(plugin.name, handler, ...args),
      replyPrivately: (content: string) => safeReply(interaction, content),
    };
  }

  private lifecycleContext(plugin: Plugin): LifecycleContext {
    const schema: ConfigSchema = plugin.definition.config ?? {};
    return {
      plugin: plugin.name,
      branding: this.options.branding,
      log: this.options.logger,
      config: async (guildId) => (await this.config.get(guildId, plugin.name, schema)).values,
      setConfig: (guildId, patch) => this.config.set(guildId, plugin.name, schema, patch),
    };
  }

  private eventContext(plugin: Plugin, client: Client): EventContext {
    return { ...this.lifecycleContext(plugin), client };
  }

  private async lifecycle(stage: string, run: (plugin: Plugin) => unknown): Promise<void> {
    const failures: Array<{ plugin: string; error: unknown }> = [];
    for (const plugin of this.registry.plugins) {
      try {
        await run(plugin);
      } catch (error) {
        failures.push({ plugin: plugin.name, error });
      }
    }
    if (failures.length) throw new LifecycleError(stage, failures);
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
