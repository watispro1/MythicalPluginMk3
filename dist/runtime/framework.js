"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Framework = void 0;
exports.createFramework = createFramework;
const customId_1 = require("../customId");
const cooldowns_1 = require("../cooldowns");
const errors_1 = require("../errors");
const permissions_1 = require("../permissions");
const registry_1 = require("../registry");
const registration_1 = require("../registration");
const reply_1 = require("../reply");
const configService_1 = require("../storage/configService");
const schema_1 = require("../config/schema");
const gates_1 = require("./gates");
const options_1 = require("./options");
/** One running instance: the plugins, their config, and the dispatch for commands, components and events. */
class Framework {
    options;
    registry;
    config;
    cooldowns = new cooldowns_1.CooldownTracker();
    listeners = [];
    client = null;
    constructor(options) {
        this.options = (0, options_1.resolveOptions)(options);
        this.registry = new registry_1.PluginRegistry(options.plugins);
        this.config = new configService_1.ConfigService(this.options.store, { ttlMs: this.options.configCacheTtlMs });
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
    async pluginConfig(plugin, guildId) {
        const p = this.mustGet(plugin);
        return (await this.config.get(guildId, p.name, p.definition.config ?? {})).values;
    }
    async setPluginConfig(plugin, guildId, patch) {
        const p = this.mustGet(plugin);
        return this.config.set(guildId, p.name, p.definition.config ?? {}, patch);
    }
    async permissionOverrides(guildId) {
        return (await this.config.get(guildId, permissions_1.PERMISSIONS_STORE_KEY, permissions_1.permissionOverrideSchema)).values;
    }
    async setPermissionOverrides(guildId, patch) {
        return this.config.set(guildId, permissions_1.PERMISSIONS_STORE_KEY, permissions_1.permissionOverrideSchema, patch);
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
        const ctx = { ...this.baseContext(resolved.plugin, interaction, pass), interaction, commandPath: resolved.path };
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
        const ctx = { ...this.baseContext(entry.plugin, interaction, pass), interaction, args: parsed.args, version: parsed.version };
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
        const resolved = this.registry.resolve(interaction.commandName, interaction.options.getSubcommand(false));
        const level = resolved?.subcommand?.level ?? entry.command.level;
        const allowed = resolved !== null && (await (0, gates_1.levelAllows)(this, interaction, resolved.path, level));
        if (!allowed) {
            await interaction.respond([]).catch((error) => this.options.logger.debug("Autocomplete answer failed:", error));
            return true;
        }
        const schema = entry.plugin.definition.config ?? {};
        const config = await (0, gates_1.readOrDefault)(this, `config for plugin ${entry.plugin.name}`, () => this.config.get(interaction.guildId, entry.plugin.name, schema), {
            values: (0, schema_1.defaultsOf)(schema),
            issues: [],
        });
        await entry.command.autocomplete(interaction, { config: config.values });
        return true;
    }
    /** Listen on a client: plugin events always, and interactions too unless the host routes them itself. */
    attach(client, options = {}) {
        if (this.listeners.length)
            throw new errors_1.FrameworkError("already_attached", "attach() was already called; call unload() first");
        this.client = client;
        for (const plugin of this.registry.plugins) {
            for (const [event, handler] of Object.entries(plugin.definition.events ?? {})) {
                if (typeof handler !== "function")
                    continue;
                const ctx = this.eventContext(plugin, client);
                const fn = (...args) => {
                    Promise.resolve()
                        .then(() => handler(ctx, ...args))
                        .catch((error) => this.options.logger.error(`Plugin ${plugin.name} failed handling ${event}:`, error));
                };
                client.on(event, fn);
                this.listeners.push({ event: event, fn });
            }
        }
        if (options.interactions) {
            const fn = (interaction) => void this.onInteraction(interaction);
            client.on("interactionCreate", fn);
            this.listeners.push({ event: "interactionCreate", fn });
        }
    }
    /** Run every plugin's onLoad. Throws LifecycleError naming each plugin that failed. */
    async load() {
        await this.lifecycle("onLoad", (p) => p.definition.onLoad?.(this.lifecycleContext(p)));
    }
    async ready(client) {
        this.client = client;
        await this.lifecycle("onReady", (p) => p.definition.onReady?.(this.eventContext(p, client)));
    }
    /** Remove listeners, then run every onUnload. */
    async unload() {
        if (this.client)
            for (const l of this.listeners)
                this.client.off(l.event, l.fn);
        this.listeners = [];
        await this.lifecycle("onUnload", (p) => p.definition.onUnload?.(this.lifecycleContext(p)));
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
            this.options.onError?.(error, { errorId, where });
            await (0, reply_1.safeReply)(interaction, this.options.messages.failed(errorId));
            return true;
        }
    }
    premiumAccess(guildId) {
        const hooks = this.options.premium;
        return {
            isPremium: async () => (guildId && hooks ? hooks.isPremium(guildId) : false),
            limit: async (key, free) => (guildId && hooks?.limit ? hooks.limit(guildId, key, free) : free),
        };
    }
    baseContext(plugin, interaction, pass) {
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
            customId: (handler, ...args) => this.customId(plugin.name, handler, ...args),
            replyPrivately: (content) => (0, reply_1.safeReply)(interaction, content),
        };
    }
    lifecycleContext(plugin) {
        const schema = plugin.definition.config ?? {};
        return {
            plugin: plugin.name,
            branding: this.options.branding,
            log: this.options.logger,
            config: async (guildId) => (await this.config.get(guildId, plugin.name, schema)).values,
            setConfig: (guildId, patch) => this.config.set(guildId, plugin.name, schema, patch),
        };
    }
    eventContext(plugin, client) {
        return { ...this.lifecycleContext(plugin), client };
    }
    async lifecycle(stage, run) {
        const failures = [];
        for (const plugin of this.registry.plugins) {
            try {
                await run(plugin);
            }
            catch (error) {
                failures.push({ plugin: plugin.name, error });
            }
        }
        if (failures.length)
            throw new errors_1.LifecycleError(stage, failures);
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
