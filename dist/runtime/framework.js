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
const host_1 = require("./host");
const health_1 = require("./health");
const logger_1 = require("../logger");
const failures_1 = require("./failures");
const options_1 = require("./options");
const pluginState_1 = require("./pluginState");
const guildData_1 = require("./guildData");
/** One running instance: the plugins, their config, and the dispatch for commands, components and events. */
class Framework {
    options;
    config;
    cooldowns = new cooldowns_1.CooldownTracker();
    host;
    loggers = new Map();
    constructor(options) {
        this.options = (0, options_1.resolveOptions)(options);
        this.config = new configService_1.ConfigService(this.options.store, { ttlMs: this.options.configCacheTtlMs });
        this.host = new host_1.PluginHost(this.runtime(), options.plugins, this.options.disabledPlugins, (plugin, error, where) => this.report(plugin, error, where, true));
        const issues = [];
        for (const name of this.host.disabled) {
            if (!this.registry.get(name))
                issues.push({ path: "disabledPlugins", message: `no plugin named "${name}"` });
            for (const dependent of this.registry.dependents(name)) {
                if (!this.host.disabled.has(dependent))
                    issues.push({ path: "disabledPlugins", message: `plugin ${dependent} depends on ${name}, so it has to start turned off too` });
            }
        }
        if (issues.length)
            throw new errors_1.DefinitionError("Framework options are invalid", issues);
    }
    /** The current plugins and their commands and components. A new registry replaces it when plugins are loaded, unloaded or reloaded at runtime. */
    get registry() {
        return this.host.registry;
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
        return !this.host.disabled.has(this.mustGet(name).name);
    }
    /** A plugin's lifecycle status: registered, loaded, failed or unloaded. */
    pluginStatus(name) {
        return this.host.statusOf(this.mustGet(name).name);
    }
    /** The logger a plugin's contexts get: the host logger scoped to the plugin. */
    pluginLogger(name) {
        let log = this.loggers.get(name);
        if (!log)
            this.loggers.set(name, (log = (0, logger_1.createScopedLogger)(this.options.logger, name)));
        return log;
    }
    /**
     * Turn a plugin off for the whole bot, without a restart: its event
     * listeners come off, its commands and components answer with the
     * pluginDisabled message, then onDisable runs. Refused while an enabled
     * plugin depends on it. Returns false when it was already off.
     */
    async disablePlugin(name) {
        return this.host.disable(this.mustGet(name));
    }
    /** Turn a plugin back on: listeners return if the framework is attached, then onEnable runs. Returns false when it was already on. */
    async enablePlugin(name) {
        return this.host.enable(this.mustGet(name));
    }
    /** Add a plugin at runtime: checked against the others, then onLoad/onReady as the framework already ran them, and its listeners go on. */
    async loadPlugin(plugin) {
        return this.host.add(plugin);
    }
    /** Remove a plugin at runtime: listeners off, handlers drained, onUnload, scoped resources released. Refused while another plugin needs it. */
    async unloadPlugin(name) {
        return this.host.remove(this.mustGet(name));
    }
    /**
     * Hot reload: swap a plugin for a new version (same name), or restart it.
     * Its dependents go down first and come back after it. A broken replacement
     * throws DefinitionError before anything is torn down.
     */
    async reloadPlugin(name, replacement) {
        return this.host.reload(this.mustGet(name), replacement);
    }
    /** Resolves when no plugin event handler, scoped listener or timer is running (or after `timeoutMs`). True when idle. */
    async idle(timeoutMs) {
        return this.host.scopes.idle(undefined, timeoutMs);
    }
    /** Whether a plugin is on in a guild: on bot-wide and not turned off there. */
    async pluginEnabledIn(plugin, guildId) {
        const p = this.mustGet(plugin);
        return !this.host.disabled.has(p.name) && !(await (0, pluginState_1.disabledInGuild)(this, p, guildId));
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
        const ctx = { ...(0, contexts_1.interactionContext)(this.runtime(), resolved.plugin, interaction, pass), interaction, commandPath: resolved.path };
        const run = resolved.subcommand ? resolved.subcommand.run.bind(resolved.subcommand) : resolved.command.run?.bind(resolved.command);
        await this.guarded(resolved.plugin, `command /${resolved.path}`, pass, () => (run ? run(ctx) : Promise.resolve()));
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
        const ctx = { ...(0, contexts_1.interactionContext)(this.runtime(), entry.plugin, interaction, pass), interaction, args: parsed.args, version: parsed.version };
        await this.guarded(entry.plugin, `component ${entry.plugin.name}/${component.name}`, pass, () => component.run(ctx));
        return true;
    }
    /** runCommand with the framework's own error reply, for bots that let the framework answer failures. */
    async handleCommand(interaction) {
        return (0, failures_1.answerFailures)(this.options, interaction, `/${interaction.commandName}`, () => this.runCommand(interaction));
    }
    async handleComponent(interaction) {
        return (0, failures_1.answerFailures)(this.options, interaction, interaction.customId, () => this.runComponent(interaction));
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
            !this.host.disabled.has(entry.plugin.name) &&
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
        if (this.host.attached)
            throw new errors_1.FrameworkError("already_attached", "attach() was already called; call unload() first");
        this.host.attachAll(client);
        if (options.interactions)
            this.host.scopes.bindRaw(client, "interactionCreate", (interaction) => void this.onInteraction(interaction));
    }
    /**
     * Run onLoad for every plugin not loaded yet, dependencies first. A plugin
     * whose dependency failed is skipped. Calling it again retries the plugins
     * that failed and never runs onLoad twice for one that loaded. Throws
     * LifecycleError naming each plugin that failed or was skipped; a failed
     * plugin's listeners stay off until it loads.
     */
    async load() {
        await this.host.load();
    }
    /** Run onReady for every plugin that loaded (or every plugin, when load() wasn't used). */
    async ready(client) {
        await this.host.ready(client);
    }
    /**
     * Remove every listener, let running handlers finish (up to drainTimeoutMs),
     * then run onUnload, dependents before the plugins they need, and release
     * what each plugin registered through its context. A plugin whose onLoad
     * failed gets no onUnload, and unload() twice runs it once.
     */
    async unload() {
        await this.host.unload();
    }
    diagnostics() {
        const { attached, registry, disabled, lifecycleFailures: recentLifecycleFailures } = this.host;
        const pluginStatus = Object.fromEntries(registry.plugins.map((p) => [p.name, this.host.statusOf(p.name)]));
        return (0, diagnostics_1.buildDiagnostics)({ attached, registry, disabled, recentLifecycleFailures, configCacheSize: this.config.cacheSize, activeCooldowns: this.cooldowns.size, pluginStatus });
    }
    /** Per-plugin status, listeners, running handlers and errors, plus an overall ok. See formatHealth() for a text version. */
    health() {
        return (0, health_1.buildHealth)(this.host);
    }
    commandsByCategory() { return (0, diagnostics_1.groupCommandsByCategory)(this.registry); }
    /** What the contexts and the plugin host call back into. */
    rt = null;
    runtime() {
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
    report(plugin, error, where, log) {
        (0, failures_1.reportPluginError)(this.options, this.host.scopes, plugin, error, where, log, () => (0, contexts_1.lifecycleContext)(this.runtime(), plugin));
    }
    async onInteraction(interaction) {
        if (interaction.isChatInputCommand())
            await this.handleCommand(interaction);
        else if (interaction.isAutocomplete())
            await this.autocomplete(interaction).catch((e) => this.options.logger.warn("Autocomplete failed:", e));
        else if (interaction.isButton() || interaction.isAnySelectMenu() || interaction.isModalSubmit())
            await this.handleComponent(interaction);
    }
    async guarded(plugin, where, pass, run) {
        try {
            await run();
        }
        catch (error) {
            pass.release();
            // The caller (or answerFailures) logs it; here it is only counted and handed to onError.
            this.report(plugin, error, where, false);
            throw error;
        }
    }
    async saveConfig(plugin, guildId, patch) {
        const schema = plugin.definition.config ?? {};
        const { values, previous } = await this.config.update(guildId, plugin.name, schema, patch, { validate: (v) => (0, failures_1.crossFieldIssues)(plugin, v) });
        const changed = (0, lifecycle_1.changedKeys)(previous, values);
        const def = plugin.definition;
        if (def.onConfigChange && changed.length) {
            try {
                await def.onConfigChange((0, contexts_1.lifecycleContext)(this.runtime(), plugin), { guildId, values, previous, changed });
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
