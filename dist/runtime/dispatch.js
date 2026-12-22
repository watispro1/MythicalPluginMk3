"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dispatchCommand = dispatchCommand;
exports.dispatchContextMenu = dispatchContextMenu;
exports.dispatchComponent = dispatchComponent;
exports.dispatchAutocomplete = dispatchAutocomplete;
/**
 * Interaction dispatch for commands, context menus, components and autocomplete,
 * plus the middleware chain that wraps handlers after gates pass.
 */
const discord_js_1 = require("discord.js");
const customId_1 = require("../customId");
const schema_1 = require("../config/schema");
const registry_1 = require("../registry");
const reply_1 = require("../reply");
const contexts_1 = require("./contexts");
const gates_1 = require("./gates");
const pluginState_1 = require("./pluginState");
async function applyDefer(interaction, mode) {
    if (!mode || interaction.deferred || interaction.replied)
        return;
    if (mode === "update") {
        const canUpdate = (interaction.isButton?.() || interaction.isAnySelectMenu?.()) && typeof interaction.deferUpdate === "function";
        if (canUpdate) {
            await interaction.deferUpdate();
            return;
        }
        await interaction.deferReply({ flags: discord_js_1.MessageFlags.Ephemeral });
        return;
    }
    if (mode === "ephemeral") {
        await interaction.deferReply({ flags: discord_js_1.MessageFlags.Ephemeral });
        return;
    }
    await interaction.deferReply();
}
function buildMiddlewareContext(kind, plugin, path, interaction, base) {
    return {
        kind,
        plugin: plugin.name,
        path,
        guildId: interaction.guildId,
        userId: interaction.user.id,
        level: base.level,
        config: base.config,
        branding: base.branding,
        log: base.log,
        interaction,
        replyPrivately: base.replyPrivately,
        service: base.service,
        requireService: base.requireService,
    };
}
function middlewareFor(rt, plugin) {
    const own = plugin.definition.middleware;
    if (!own?.length)
        return rt.options.middleware;
    return rt.options.middleware.length ? [...rt.options.middleware, ...own] : own;
}
async function runChain(middleware, ctx, handler) {
    if (!middleware.length)
        return handler();
    let index = -1;
    const step = async (i) => {
        if (i <= index)
            throw new Error("middleware called next() more than once");
        index = i;
        const fn = middleware[i];
        if (!fn)
            return handler();
        await fn(ctx, () => step(i + 1));
    };
    await step(0);
}
async function guarded(rt, kind, plugin, path, where, pass, run) {
    const start = performance.now();
    let failed = false;
    const work = (async () => {
        try {
            await run();
        }
        catch (error) {
            failed = true;
            pass.release();
            rt.reportError(plugin, error, where);
            throw error;
        }
        finally {
            rt.metrics.record(kind, plugin.name, path, performance.now() - start, failed);
        }
    })();
    return rt.scopes.track(plugin.name, work);
}
async function dispatchCommand(rt, interaction) {
    const group = typeof interaction.options.getSubcommandGroup === "function" ? interaction.options.getSubcommandGroup(false) : null;
    const sub = interaction.options.getSubcommand(false);
    const resolved = rt.registry.resolve(interaction.commandName, sub, group);
    if (!resolved)
        return false;
    const { command, group: grp, subcommand } = resolved;
    const botPermissions = [...(command.botPermissions ?? []), ...(grp?.botPermissions ?? []), ...(subcommand?.botPermissions ?? [])];
    const pass = await (0, gates_1.passGates)(rt, {
        interaction,
        plugin: resolved.plugin,
        path: resolved.path,
        label: `/${resolved.path}`,
        level: subcommand?.level ?? grp?.level ?? command.level,
        cooldown: subcommand?.cooldown ?? grp?.cooldown ?? command.cooldown,
        premiumOnly: subcommand?.premiumOnly ?? grp?.premiumOnly ?? command.premiumOnly,
        guildOnly: command.guildOnly,
        botPermissions: botPermissions.length ? botPermissions : undefined,
    });
    if (!pass)
        return true;
    const base = (0, contexts_1.interactionContext)(rt, resolved.plugin, interaction, pass);
    const ctx = { ...base, interaction, commandPath: resolved.path };
    const run = subcommand ? subcommand.run.bind(subcommand) : command.run?.bind(command);
    const defer = subcommand?.defer ?? grp?.defer ?? command.defer;
    const mwCtx = buildMiddlewareContext("command", resolved.plugin, resolved.path, interaction, base);
    await guarded(rt, "command", resolved.plugin, resolved.path, `command /${resolved.path}`, pass, async () => {
        await applyDefer(interaction, defer);
        await runChain(middlewareFor(rt, resolved.plugin), mwCtx, () => (run ? run(ctx) : Promise.resolve()));
    });
    return true;
}
function menuKindOf(interaction) {
    if (interaction.commandType === discord_js_1.ApplicationCommandType.User)
        return "user";
    if (interaction.commandType === discord_js_1.ApplicationCommandType.Message)
        return "message";
    return null;
}
async function dispatchContextMenu(rt, interaction) {
    const kind = menuKindOf(interaction);
    if (!kind)
        return false;
    const entry = rt.registry.contextMenu(kind, interaction.commandName);
    if (!entry)
        return false;
    const menu = entry.contextMenu;
    const path = `${kind}:${menu.name}`;
    const pass = await (0, gates_1.passGates)(rt, {
        interaction,
        plugin: entry.plugin,
        path,
        label: menu.name,
        level: menu.level,
        cooldown: menu.cooldown,
        premiumOnly: menu.premiumOnly,
        guildOnly: menu.guildOnly,
        botPermissions: menu.botPermissions,
    });
    if (!pass)
        return true;
    const base = (0, contexts_1.interactionContext)(rt, entry.plugin, interaction, pass);
    const ctx = { ...base, interaction, kind, commandName: menu.name };
    const mwCtx = buildMiddlewareContext("contextMenu", entry.plugin, path, interaction, base);
    await guarded(rt, "contextMenu", entry.plugin, path, `contextMenu ${path}`, pass, async () => {
        await applyDefer(interaction, menu.defer);
        await runChain(middlewareFor(rt, entry.plugin), mwCtx, () => menu.run(ctx));
    });
    return true;
}
async function dispatchComponent(rt, interaction) {
    const parsed = (0, customId_1.parseCustomId)(rt.options.customIdPrefix, interaction.customId);
    if (!parsed) {
        if (!rt.ownsCustomId(interaction.customId))
            return false;
        await (0, reply_1.safeReply)(interaction, rt.options.messages.staleComponent());
        return true;
    }
    const entry = rt.registry.component(parsed.plugin, parsed.handler);
    const component = entry?.component;
    if (!entry || !component || (parsed.version !== component.version && !(component.accepts ?? []).includes(parsed.version))) {
        rt.options.logger.debug(`Stale component ${interaction.customId}`);
        await (0, reply_1.safeReply)(interaction, rt.options.messages.staleComponent());
        return true;
    }
    if ((component.kind === "button" && (typeof interaction.isButton !== "function" || !interaction.isButton())) ||
        (component.kind === "select" && (typeof interaction.isAnySelectMenu !== "function" || !interaction.isAnySelectMenu())) ||
        (component.kind === "modal" && (typeof interaction.isModalSubmit !== "function" || !interaction.isModalSubmit()))) {
        rt.pluginLogger(entry.plugin.name).warn(`Component ${entry.plugin.name}/${component.name} expects a ${component.kind} interaction.`);
        await (0, reply_1.safeReply)(interaction, rt.options.messages.staleComponent());
        return true;
    }
    const ownerId = component.ownerArg === undefined ? null : (parsed.args[component.ownerArg] ?? "");
    const path = `${entry.plugin.name}/${component.name}`;
    const pass = await (0, gates_1.passGates)(rt, {
        interaction,
        plugin: entry.plugin,
        path,
        label: component.label ?? entry.plugin.name,
        level: component.level,
        cooldown: component.cooldown,
        premiumOnly: component.premiumOnly,
        guildOnly: component.guildOnly,
        botPermissions: component.botPermissions,
        ownerId,
    });
    if (!pass)
        return true;
    const base = (0, contexts_1.interactionContext)(rt, entry.plugin, interaction, pass);
    const ctx = { ...base, interaction, args: parsed.args, version: parsed.version };
    const mwCtx = buildMiddlewareContext("component", entry.plugin, path, interaction, base);
    await guarded(rt, "component", entry.plugin, path, `component ${path}`, pass, async () => {
        await applyDefer(interaction, component.defer);
        await runChain(middlewareFor(rt, entry.plugin), mwCtx, () => component.run(ctx));
    });
    return true;
}
async function dispatchAutocomplete(rt, interaction) {
    const entry = rt.registry.command(interaction.commandName);
    if (!entry)
        return false;
    const group = typeof interaction.options.getSubcommandGroup === "function" ? interaction.options.getSubcommandGroup(false) : null;
    const resolved = (0, registry_1.resolveEntry)(entry, interaction.options.getSubcommand(false), group);
    const handler = resolved?.subcommand?.autocomplete
        ? resolved.subcommand.autocomplete.bind(resolved.subcommand)
        : entry.command.autocomplete?.bind(entry.command);
    if (!handler)
        return false;
    const level = resolved?.subcommand?.level ?? resolved?.group?.level ?? entry.command.level;
    const allowed = resolved !== null &&
        rt.isPluginEnabled(entry.plugin.name) &&
        !(await (0, gates_1.readOrDefault)(rt, `plugin switches for guild ${String(interaction.guildId)}`, () => (0, pluginState_1.disabledInGuild)(rt, entry.plugin, interaction.guildId), false)) &&
        (await (0, gates_1.levelAllows)(rt, interaction, resolved.path, level));
    if (!allowed) {
        await interaction.respond([]).catch((error) => rt.options.logger.debug("Autocomplete answer failed:", error));
        return true;
    }
    const schema = entry.plugin.definition.config ?? {};
    const config = await (0, gates_1.readOrDefault)(rt, `config for plugin ${entry.plugin.name}`, () => (0, pluginState_1.effectiveConfig)(rt, entry.plugin, interaction.guildId), {
        values: (0, schema_1.defaultsOf)(schema),
        issues: [],
    });
    const ctx = (0, contexts_1.autocompleteContext)(rt, entry.plugin, interaction, config, resolved.path);
    const start = performance.now();
    let failed = false;
    const work = (async () => {
        try {
            await handler(ctx);
        }
        catch (error) {
            failed = true;
            rt.reportError(entry.plugin, error, `autocomplete /${resolved.path}`);
            throw error;
        }
        finally {
            rt.metrics.record("autocomplete", entry.plugin.name, resolved.path, performance.now() - start, failed);
        }
    })();
    await rt.scopes.track(entry.plugin.name, work);
    return true;
}
