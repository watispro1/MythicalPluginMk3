"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Framework = void 0;
exports.createFramework = createFramework;
const customId_1 = require("../customId");
const cooldowns_1 = require("../cooldowns");
const errors_1 = require("../errors");
const diagnostics_1 = require("../diagnostics");
const permissions_1 = require("../permissions");
const registry_1 = require("../registry");
const registration_1 = require("../registration");
const reply_1 = require("../reply");
const configService_1 = require("../storage/configService");
const schema_1 = require("../config/schema");
const gates_1 = require("./gates");
const contexts_1 = require("./contexts");
const lifecycle_1 = require("./lifecycle");
const options_1 = require("./options");
const pluginState_1 = require("./pluginState");
const guildData_1 = require("./guildData");
/** One running instance: the plugins, their config, and the dispatch for commands, components and events. */
class Framework {
    options;
    registry;
    config;
    cooldowns = new cooldowns_1.CooldownTracker();
    listeners = [];
    client = null;
    attached = false;
    disabled;
    lifecycleFailures = [];
    constructor(options) {
        this.options = (0, options_1.resolveOptions)(options);
        this.registry = new registry_1.PluginRegistry(options.plugins, { reservedCommands: this.options.reservedCommands });
        this.config = new configService_1.ConfigService(this.options.store, { ttlMs: this.options.configCacheTtlMs });
        this.disabled = new Set(this.options.disabledPlugins);
        const issues = [];
        for (const name of this.disabled) {
            if (!this.registry.get(name))
                issues.push({ path: "disabledPlugins", message: `no plugin named "${name}"` });
            for (const dependent of this.registry.dependents(name)) {
                if (!this.disabled.has(dependent))
                    issues.push({ path: "disabledPlugins", message: `plugin ${dependent} depends on ${name}, so it has to start turned off too` });
            }
        }
        if (issues.length)
            throw new errors_1.DefinitionError("Framework options are invalid", issues);
    }
    /** The builder for one of this framework's commands (for hosts that register through their own loader). */
    commandBuilder(name) {
        const entry = this.registry.command(name);
        if (!entry)
            throw new errors_1.FrameworkError("unknown_command", `No plugin defines /${name}`);
        return (0, registration_1.buildCommand)(entry.command);
    }
    /** Registration payloads for every plugin command. */
    commandPayloads() {
        return this.registry.allCommands().map((e) => (0, registration_1.buildCommand)(e.command).toJSON());
    }
    /** The lowest level any part of a command needs, before guild overrides. For help pages that list what a member can run. */
    declaredLevel(name) {
        const entry = this.registry.command(name);
        if (!entry)
            throw new errors_1.FrameworkError("unknown_command", `No plugin defines /${name}`);
        const own = (0, permissions_1.levelValue)(entry.command.level);
        const subs = entry.command.subcommands ?? [];
        return subs.length ? Math.min(...subs.map((s) => (0, permissions_1.levelValue)(s.level ?? entry.command.level))) : own;
    }
    /** A member's level from Discord permissions alone (no overrides, not the guild owner). */
    levelFromPermissions(permissions) {
        return (0, permissions_1.memberLevel)({ userId: "", roleIds: [], permissions, isGuildOwner: false }, undefined, this.options.levelRules);
    }
    ownsCustomId(customId) {
        return customId.startsWith(`${this.options.customIdPrefix}:`);
    }
    /** A customId for a plugin's component at its current version. Throws for an unknown component. */
    customId(plugin, handler, ...args) {
        const entry = this.registry.component(plugin, handler);
        if (!entry)
            throw new errors_1.FrameworkError("unknown_component", `Plugin ${plugin} has no component "${handler}"`);
        return (0, customId_1.encodeCustomId)(this.options.customIdPrefix, plugin, handler, entry.component.version, args);
    }
    /** A guild's config for a plugin as its handlers see it (overrideConfig applied). */
    async pluginConfig(plugin, guildId) {
        return (await (0, pluginState_1.effectiveConfig)(this, this.mustGet(plugin), guildId)).values;
    }
    /** Save part of a guild's config and run the plugin's onConfigChange. Returns what was saved, before overrideConfig. */
    async setPluginConfig(plugin, guildId, patch) {
        return this.saveConfig(this.mustGet(plugin), guildId, patch);
    }
    isPluginEnabled(name) {
        return !this.disabled.has(this.mustGet(name).name);
    }
    /**
     * Turn a plugin off for the whole bot, without a restart: its event
     * listeners come off, its commands and components answer with the
     * pluginDisabled message, then onDisable runs. Refused while an enabled
     * plugin depends on it. Returns false when it was already off.
     */
    async disablePlugin(name) {
        const plugin = this.mustGet(name);
        if (this.disabled.has(plugin.name))
            return false;
        const users = this.registry.dependents(plugin.name).filter((d) => !this.disabled.has(d));
        if (users.length)
            throw new errors_1.FrameworkError("plugin_in_use", `Plugin ${plugin.name} can't be turned off while ${users.join(", ")} depend${users.length === 1 ? "s" : ""} on it`);
        this.disabled.add(plugin.name);
        this.detach((l) => l.plugin === plugin.name);
        await (0, lifecycle_1.runStage)([plugin], "onDisable", (p) => p.definition.onDisable?.((0, contexts_1.lifecycleContext)(this, p)), { skipDependents: false });
        return true;
    }
    /** Turn a plugin back on: listeners return if the framework is attached, then onEnable runs. Returns false when it was already on. */
    async enablePlugin(name) {
        const plugin = this.mustGet(name);
        if (!this.disabled.has(plugin.name))
            return false;
        const off = this.registry.dependencies(plugin.name).filter((d) => this.disabled.has(d));
        if (off.length)
            throw new errors_1.FrameworkError("dependency_disabled", `Plugin ${plugin.name} needs ${off.join(", ")}, which ${off.length === 1 ? "is" : "are"} turned off`);
        this.disabled.delete(plugin.name);
        if (this.attached && this.client)
            this.attachEvents(plugin, this.client);
        await (0, lifecycle_1.runStage)([plugin], "onEnable", (p) => p.definition.onEnable?.((0, contexts_1.lifecycleContext)(this, p)), { skipDependents: false });
        return true;
    }
    /** Whether a plugin is on in a guild: on bot-wide and not turned off there. */
    async pluginEnabledIn(plugin, guildId) {
        const p = this.mustGet(plugin);
        return !this.disabled.has(p.name) && !(await (0, pluginState_1.disabledInGuild)(this, p, guildId));
    }
    /** The plugins a guild turned off. */
    async disabledPluginsIn(guildId) {
        return (await this.config.get(guildId, pluginState_1.PLUGINS_STORE_KEY, pluginState_1.pluginSwitchSchema)).values.disabled;
    }
    /** Turn a plugin off or back on in one guild. Throws for a plugin with canDisable: false. */
    async setPluginEnabledIn(plugin, guildId, enabled) {
        const p = this.mustGet(plugin);
        if (!enabled && p.definition.canDisable === false)
            throw new errors_1.FrameworkError("cannot_disable", `Plugin ${p.name} can't be turned off in a guild`);
        const saved = await this.config.update(guildId, pluginState_1.PLUGINS_STORE_KEY, pluginState_1.pluginSwitchSchema, (current) => {
            const others = current.disabled.filter((n) => n !== p.name);
            return { disabled: enabled ? others : [...others, p.name] };
        });
        return saved.values.disabled;
    }
    async permissionOverrides(guildId) {
        return (await this.config.get(guildId, permissions_1.PERMISSIONS_STORE_KEY, permissions_1.permissionOverrideSchema)).values;
    }
    async setPermissionOverrides(guildId, patch) {
        return this.config.set(guildId, permissions_1.PERMISSIONS_STORE_KEY, permissions_1.permissionOverrideSchema, patch);
    }
    /** Everything stored for a guild (plugin configs, permission overrides, plugin switches), as saved. */
    async exportGuildData(guildId) {
        return (0, guildData_1.exportGuildData)(this, guildId);
    }
    /**
     * Run a slash command this framework owns. Returns false when it doesn't own
     * the command. Handler errors are rethrown (after the cooldown is given back)
     * so a host with its own error reporting can handle them.
     */
    async runCommand(interaction) {
        const sub = interaction.options.getSubcommand(false);
        const resolved = this.registry.resolve(interaction.commandName, sub);
        if (!resolved)
            return false;
        const gated = resolved.subcommand ?? resolved.command;
        const pass = await (0, gates_1.passGates)(this, {
            interaction,
            plugin: resolved.plugin,
            path: resolved.path,
            label: `/${resolved.path}`,
            level: gated.level ?? (resolved.subcommand ? resolved.command.level : undefined),
            cooldown: gated.cooldown ?? (resolved.subcommand ? resolved.command.cooldown : undefined),
            premiumOnly: gated.premiumOnly ?? resolved.command.premiumOnly,
            guildOnly: resolved.command.guildOnly,
        });
        if (!pass)
            return true;
        const ctx = { ...(0, contexts_1.interactionContext)(this, resolved.plugin, interaction, pass), interaction, commandPath: resolved.path };
        const run = resolved.subcommand ? resolved.subcommand.run.bind(resolved.subcommand) : resolved.command.run?.bind(resolved.command);
        await this.guarded(pass, () => (run ? run(ctx) : Promise.resolve()));
        return true;
    }
    /**
     * Run the component a customId points at. Returns false for ids without this
     * framework's prefix. A known prefix with an unknown handler or an
     * unaccepted version gets the stale-component reply.
     */
    async runComponent(interaction) {
        const parsed = (0, customId_1.parseCustomId)(this.options.customIdPrefix, interaction.customId);
        if (!parsed) {
            if (!this.ownsCustomId(interaction.customId))
                return false;
            await (0, reply_1.safeReply)(interaction, this.options.messages.staleComponent());
            return true;
        }
        const entry = this.registry.component(parsed.plugin, parsed.handler);
        const component = entry?.component;
        if (!entry || !component || (parsed.version !== component.version && !(component.accepts ?? []).includes(parsed.version))) {
            this.options.logger.debug(`Stale component ${interaction.customId}`);
            await (0, reply_1.safeReply)(interaction, this.options.messages.staleComponent());
            return true;
        }
        const ownerId = component.ownerArg === undefined ? null : (parsed.args[component.ownerArg] ?? "");
        const pass = await (0, gates_1.passGates)(this, {
            interaction,
            plugin: entry.plugin,
            path: `${entry.plugin.name}/${component.name}`,
            label: component.label ?? entry.plugin.name,
            level: component.level,
            cooldown: component.cooldown,
            premiumOnly: component.premiumOnly,
            ownerId,
        });
        if (!pass)
            return true;
        const ctx = { ...(0, contexts_1.interactionContext)(this, entry.plugin, interaction, pass), interaction, args: parsed.args, version: parsed.version };
        await this.guarded(pass, () => component.run(ctx));
        return true;
    }
    /** runCommand with the framework's own error reply, for bots that let the framework answer failures. */
    async handleCommand(interaction) {
        return this.answerFailures(interaction, `/${interaction.commandName}`, () => this.runCommand(interaction));
    }
    async handleComponent(interaction) {
        return this.answerFailures(interaction, interaction.customId, () => this.runComponent(interaction));
    }
    /**
     * Answer an autocomplete request for a plugin command. Members below the
     * command's level (overrides included) get no choices, since Discord
     * doesn't know about framework levels and the choices may be restricted.
     */
    async autocomplete(interaction) {
        const entry = this.registry.command(interaction.commandName);
        if (!entry?.command.autocomplete)
            return false;
        // The entry is looked up once; the subcommand is picked from it rather than resolved again.
        const resolved = (0, registry_1.resolveEntry)(entry, interaction.options.getSubcommand(false));
        const level = resolved?.subcommand?.level ?? entry.command.level;
        const allowed = resolved !== null &&
            !this.disabled.has(entry.plugin.name) &&
            !(await (0, gates_1.readOrDefault)(this, `plugin switches for guild ${String(interaction.guildId)}`, () => (0, pluginState_1.disabledInGuild)(this, entry.plugin, interaction.guildId), false)) &&
            (await (0, gates_1.levelAllows)(this, interaction, resolved.path, level));
        if (!allowed) {
            await interaction.respond([]).catch((error) => this.options.logger.debug("Autocomplete answer failed:", error));
            return true;
        }
        const schema = entry.plugin.definition.config ?? {};
        const config = await (0, gates_1.readOrDefault)(this, `config for plugin ${entry.plugin.name}`, () => (0, pluginState_1.effectiveConfig)(this, entry.plugin, interaction.guildId), {
            values: (0, schema_1.defaultsOf)(schema),
            issues: [],
        });
        await entry.command.autocomplete(interaction, { config: config.values });
        return true;
    }
    /** Listen on a client: events of enabled plugins always, and interactions too unless the host routes them itself. */
    attach(client, options = {}) {
        if (this.attached)
            throw new errors_1.FrameworkError("already_attached", "attach() was already called; call unload() first");
        this.attached = true;
        this.client = client;
        for (const plugin of this.registry.plugins)
            if (!this.disabled.has(plugin.name))
                this.attachEvents(plugin, client);
        if (options.interactions) {
            const fn = (interaction) => void this.onInteraction(interaction);
            client.on("interactionCreate", fn);
            this.listeners.push({ plugin: null, event: "interactionCreate", fn });
        }
    }
    /**
     * Run every plugin's onLoad, dependencies first. A plugin whose dependency
     * failed is skipped. Throws LifecycleError naming each plugin that failed or
     * was skipped.
     */
    async load() {
        await this.runTracked("onLoad", () => (0, lifecycle_1.runStage)(this.registry.plugins, "onLoad", (p) => p.definition.onLoad?.((0, contexts_1.lifecycleContext)(this, p)), { skipDependents: true }));
    }
    async ready(client) {
        this.client = client;
        await this.runTracked("onReady", () => (0, lifecycle_1.runStage)(this.registry.plugins, "onReady", (p) => p.definition.onReady?.((0, contexts_1.eventContext)(this, p, client)), { skipDependents: true }));
    }
    /** Remove every listener, then run every onUnload, dependents before the plugins they need. */
    async unload() {
        this.detach(() => true);
        this.attached = false;
        await this.runTracked("onUnload", () => (0, lifecycle_1.runStage)([...this.registry.plugins].reverse(), "onUnload", (p) => p.definition.onUnload?.((0, contexts_1.lifecycleContext)(this, p)), { skipDependents: false }));
    }
    diagnostics() {
        const { attached, registry, disabled, lifecycleFailures: recentLifecycleFailures } = this;
        return (0, diagnostics_1.buildDiagnostics)({ attached, registry, disabled, recentLifecycleFailures, configCacheSize: this.config.cacheSize, activeCooldowns: this.cooldowns.size });
    }
    commandsByCategory() { return (0, diagnostics_1.groupCommandsByCategory)(this.registry); }
    async runTracked(stage, fn) {
        try {
            await fn();
        }
        catch (error) {
            (0, diagnostics_1.recordLifecycleFailure)(this.lifecycleFailures, stage, error);
            throw error;
        }
    }
    attachEvents(plugin, client) {
        for (const [event, handler] of Object.entries(plugin.definition.events ?? {})) {
            if (typeof handler !== "function")
                continue;
            const ctx = (0, contexts_1.eventContext)(this, plugin, client);
            const fn = (...args) => {
                Promise.resolve()
                    .then(() => handler(ctx, ...args))
                    .catch((error) => this.options.logger.error(`Plugin ${plugin.name} failed handling ${event}:`, error));
            };
            client.on(event, fn);
            this.listeners.push({ plugin: plugin.name, event: event, fn });
        }
    }
    detach(which) {
        const client = this.client;
        this.listeners = this.listeners.filter((l) => {
            if (!which(l))
                return true;
            client?.off(l.event, l.fn);
            return false;
        });
    }
    async onInteraction(interaction) {
        if (interaction.isChatInputCommand())
            await this.handleCommand(interaction);
        else if (interaction.isAutocomplete())
            await this.autocomplete(interaction).catch((e) => this.options.logger.warn("Autocomplete failed:", e));
        else if (interaction.isButton() || interaction.isAnySelectMenu() || interaction.isModalSubmit())
            await this.handleComponent(interaction);
    }
    async guarded(pass, run) {
        try {
            await run();
        }
        catch (error) {
            pass.release();
            throw error;
        }
    }
    async answerFailures(interaction, where, run) {
        try {
            return await run();
        }
        catch (error) {
            const errorId = this.options.newErrorId();
            this.options.logger.error(`[${errorId}] ${where} failed:`, error);
            this.reportError(error, errorId, where);
            await (0, reply_1.safeReply)(interaction, this.options.messages.failed(errorId));
            return true;
        }
    }
    /** Call the host's onError without letting a hook that throws (or rejects) stop the member's error reply. */
    reportError(error, errorId, where) {
        const hook = this.options.onError;
        if (!hook)
            return;
        const failed = (hookError) => this.options.logger.error(`[${errorId}] onError hook failed:`, hookError);
        try {
            const result = hook(error, { errorId, where });
            if (result instanceof Promise)
                result.catch(failed);
        }
        catch (hookError) {
            failed(hookError);
        }
    }
    async saveConfig(plugin, guildId, patch) {
        const schema = plugin.definition.config ?? {};
        const { values, previous } = await this.config.update(guildId, plugin.name, schema, patch);
        const changed = (0, lifecycle_1.changedKeys)(previous, values);
        const def = plugin.definition;
        if (def.onConfigChange && changed.length) {
            try {
                await def.onConfigChange((0, contexts_1.lifecycleContext)(this, plugin), { guildId, values, previous, changed });
            }
            catch (error) {
                this.options.logger.error(`Plugin ${plugin.name} failed handling a config change in guild ${guildId}:`, error);
            }
        }
        return values;
    }
    mustGet(name) {
        const plugin = this.registry.get(name);
        if (!plugin)
            throw new errors_1.FrameworkError("unknown_plugin", `No plugin named ${name}`);
        return plugin;
    }
}
exports.Framework = Framework;
function createFramework(options) {
    return new Framework(options);
}
