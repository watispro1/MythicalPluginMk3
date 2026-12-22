"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Framework = void 0;
exports.createFramework = createFramework;
const customId_1 = require("../customId");
const cooldowns_1 = require("../cooldowns");
const errors_1 = require("../errors");
const diagnostics_1 = require("../diagnostics");
const permissions_1 = require("../permissions");
const registration_1 = require("../registration");
const events_1 = require("../events");
const services_1 = require("../services");
const configService_1 = require("../storage/configService");
const contexts_1 = require("./contexts");
const dispatch_1 = require("./dispatch");
const lifecycle_1 = require("./lifecycle");
const host_1 = require("./host");
const health_1 = require("./health");
const metrics_1 = require("./metrics");
const logger_1 = require("../logger");
const failures_1 = require("./failures");
const options_1 = require("./options");
const pluginState_1 = require("./pluginState");
const guildData_1 = require("./guildData");
const app_1 = require("../app");
/** One running instance: the app's standalone handlers, the plugins, their config, and the dispatch for commands, components and events. */
class Framework {
    options;
    config;
    cooldowns = new cooldowns_1.CooldownTracker();
    host;
    metricsTracker = new metrics_1.MetricsTracker();
    loggers = new Map();
    constructor(options) {
        this.options = (0, options_1.resolveOptions)(options);
        this.config = new configService_1.ConfigService(this.options.store, { ttlMs: this.options.configCacheTtlMs });
        const plugins = [...(options.plugins ?? [])];
        const app = (0, app_1.buildAppPlugin)(options.app, plugins);
        if (app)
            plugins.push(app);
        this.host = new host_1.PluginHost(this.runtime(), plugins, this.options.disabledPlugins, (plugin, error, where) => this.report(plugin, error, where, true));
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
    /** The builder for one of this framework's user or message context menus. */
    contextMenuBuilder(kind, name) {
        const entry = this.registry.contextMenu(kind, name);
        if (!entry)
            throw new errors_1.FrameworkError("unknown_command", `No plugin defines ${kind} context menu "${name}"`);
        return (0, registration_1.buildContextMenu)(entry.contextMenu);
    }
    /** Registration payloads for every plugin slash command. */
    commandPayloads() {
        return this.registry.allCommands().map((e) => (0, registration_1.buildCommand)(e.command).toJSON());
    }
    /** Registration payloads for every plugin user or message context menu command. */
    contextMenuPayloads() {
        return this.registry.allContextMenus().map((e) => (0, registration_1.buildContextMenu)(e.contextMenu).toJSON());
    }
    /** Registration payloads for every plugin slash command and context menu combined. */
    allCommandPayloads() {
        return [...this.commandPayloads(), ...this.contextMenuPayloads()];
    }
    /** The lowest level any part of a command needs, before guild overrides. For help pages that list what a member can run. */
    declaredLevel(name) {
        const entry = this.registry.command(name);
        if (!entry)
            throw new errors_1.FrameworkError("unknown_command", `No plugin defines /${name}`);
        const own = (0, permissions_1.levelValue)(entry.command.level);
        const levels = [];
        for (const s of entry.command.subcommands ?? [])
            levels.push((0, permissions_1.levelValue)(s.level ?? entry.command.level));
        for (const g of entry.command.subcommandGroups ?? []) {
            for (const s of g.subcommands)
                levels.push((0, permissions_1.levelValue)(s.level ?? g.level ?? entry.command.level));
        }
        return levels.length ? Math.min(...levels) : own;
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
    /** Read a service exposed by a loaded plugin via provides(), or undefined when unavailable. */
    service(key) {
        return this.host.serviceOf((0, services_1.servicePluginName)(key));
    }
    /** Like service(), but throws FrameworkError("service_unavailable") when the service is not available. */
    requireService(key) {
        const plugin = (0, services_1.servicePluginName)(key);
        const value = this.host.serviceOf(plugin);
        if (value === undefined)
            throw new errors_1.FrameworkError("service_unavailable", `Service from plugin "${plugin}" is not available`);
        return value;
    }
    /** Emit a typed inter-plugin event to all active subscribers. Returns how many handlers ran. */
    async emitEvent(key, payload) {
        return this.host.eventBus.emit((0, events_1.eventKeyName)(key), payload, (plugin) => this.host.canReceiveEvents(plugin));
    }
    /** Subscribe to a typed inter-plugin event from host code. Returns an unsubscribe function. */
    onEvent(key, handler) {
        return this.host.eventBus.on((0, events_1.eventKeyName)(key), handler, {
            onError: (error) => this.options.logger.error(`Host event handler for "${(0, events_1.eventKeyName)(key)}" failed:`, error),
        });
    }
    /** The logger a plugin's contexts get: the host logger scoped to the plugin. */
    pluginLogger(name) {
        let log = this.loggers.get(name);
        if (!log)
            this.loggers.set(name, (log = (0, logger_1.createScopedLogger)(this.options.logger, name)));
        return log;
    }
    /** Turn a plugin off for the whole bot without a restart; refused while an enabled plugin depends on it. */
    async disablePlugin(name) {
        return this.host.disable(this.mustGet(name));
    }
    /** Turn a plugin back on and run onEnable. Returns false when it was already on. */
    async enablePlugin(name) {
        return this.host.enable(this.mustGet(name));
    }
    /** Add a plugin at runtime. */
    async loadPlugin(plugin) {
        return this.host.add(plugin);
    }
    /** Remove a plugin at runtime. Refused while another plugin depends on it. */
    async unloadPlugin(name) {
        return this.host.remove(this.mustGet(name));
    }
    /** Hot reload: swap a plugin for a new version (same name) or restart it; dependents reload around it. */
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
        return (0, guildData_1.exportGuildData)(this, guildId, this.options.now);
    }
    /** Run a slash command this framework owns. Returns false if unowned; rethrows handler errors after releasing cooldown. */
    runCommand(interaction) { return (0, dispatch_1.dispatchCommand)(this.dispatcher(), interaction); }
    /** Run a user or message context menu command this framework owns. */
    runContextMenu(interaction) { return (0, dispatch_1.dispatchContextMenu)(this.dispatcher(), interaction); }
    /** Run the component a customId points at. Returns false for ids without this framework's prefix. */
    runComponent(interaction) { return (0, dispatch_1.dispatchComponent)(this.dispatcher(), interaction); }
    /** runCommand with the framework's own error reply. */
    handleCommand(interaction) {
        return (0, failures_1.answerFailures)(this.options, interaction, `/${interaction.commandName}`, () => this.runCommand(interaction));
    }
    handleContextMenu(interaction) {
        return (0, failures_1.answerFailures)(this.options, interaction, interaction.commandName, () => this.runContextMenu(interaction));
    }
    handleComponent(interaction) {
        return (0, failures_1.answerFailures)(this.options, interaction, interaction.customId, () => this.runComponent(interaction));
    }
    /** Answer an autocomplete request for a plugin command (members below required level get no choices). */
    autocomplete(interaction) { return (0, dispatch_1.dispatchAutocomplete)(this.dispatcher(), interaction); }
    /** Run a text (prefix) command on a message. Returns false when the message is not one of this framework's commands. */
    runMessage(message) { return (0, dispatch_1.dispatchMessage)(this.dispatcher(), message); }
    /** runMessage with the framework's own error reply. */
    handleMessage(message) { return (0, dispatch_1.handleMessage)(this.dispatcher(), message); }
    /** Listen on a client: events of enabled plugins always, and interactions and/or text commands when asked. */
    attach(client, options = {}) {
        if (this.host.attached)
            throw new errors_1.FrameworkError("already_attached", "attach() was already called; call unload() first");
        this.host.attachAll(client);
        if (options.interactions)
            this.host.scopes.bindRaw(client, "interactionCreate", (interaction) => void this.onInteraction(interaction));
        if (options.messages)
            this.host.scopes.bindRaw(client, "messageCreate", (message) => void this.handleMessage(message));
    }
    /** Run onLoad for every plugin not loaded yet, dependencies first; retries failed plugins and throws LifecycleError on failures. */
    load() { return this.host.load(); }
    /** Run onReady for every plugin that loaded (or every plugin, when load() wasn't used). */
    ready(client) { return this.host.ready(client); }
    /** Detach listeners, drain running handlers (up to drainTimeoutMs), run onUnload dependents-first, and release scoped resources. */
    unload() { return this.host.unload(); }
    diagnostics() {
        const { attached, registry, disabled, lifecycleFailures: recentLifecycleFailures } = this.host;
        const pluginStatus = Object.fromEntries(registry.plugins.map((p) => [p.name, this.host.statusOf(p.name)]));
        return (0, diagnostics_1.buildDiagnostics)({ attached, registry, disabled, recentLifecycleFailures, configCacheSize: this.config.cacheSize, activeCooldowns: this.cooldowns.size, pluginStatus });
    }
    /** Per-plugin status, listeners, running handlers and errors, plus an overall ok. See formatHealth() for a text version. */
    health() {
        return (0, health_1.buildHealth)(this.host);
    }
    /** Per-handler invocation counts, error counts and latency stats. See formatMetrics() for a text version. */
    metrics() {
        return this.metricsTracker.snapshot();
    }
    /** Clear recorded invocation metrics. */
    resetMetrics() {
        this.metricsTracker.reset();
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
            service: (key) => fw.service(key),
            requireService: (key) => fw.requireService(key),
            emitEvent: (key, payload) => fw.emitEvent(key, payload),
            onPluginEvent: (plugin, key, handler) => fw.host.eventBus.on((0, events_1.eventKeyName)(key), handler, {
                plugin: plugin.name,
                onError: (error) => fw.report(plugin, error, `eventBus ${(0, events_1.eventKeyName)(key)}`, true),
            }),
        });
    }
    disp = null;
    dispatcher() {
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
    report(plugin, error, where, log) {
        (0, failures_1.reportPluginError)(this.options, this.host.scopes, plugin, error, where, log, () => (0, contexts_1.lifecycleContext)(this.runtime(), plugin));
    }
    async onInteraction(interaction) {
        if (interaction.isChatInputCommand())
            await this.handleCommand(interaction);
        else if (interaction.isContextMenuCommand())
            await this.handleContextMenu(interaction);
        else if (interaction.isAutocomplete())
            await this.autocomplete(interaction).catch((e) => this.options.logger.warn("Autocomplete failed:", e));
        else if (interaction.isButton() || interaction.isAnySelectMenu() || interaction.isModalSubmit())
            await this.handleComponent(interaction);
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
