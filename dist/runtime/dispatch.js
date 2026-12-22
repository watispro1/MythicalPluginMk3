"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dispatchCommand = dispatchCommand;
exports.dispatchMessage = dispatchMessage;
exports.handleMessage = handleMessage;
exports.dispatchContextMenu = dispatchContextMenu;
exports.dispatchComponent = dispatchComponent;
exports.dispatchAutocomplete = dispatchAutocomplete;
/**
 * Dispatch for slash commands, text (prefix) commands, context menus, components
 * and autocomplete, plus the middleware chain that wraps handlers after gates pass.
 */
const discord_js_1 = require("discord.js");
const customId_1 = require("../customId");
const schema_1 = require("../config/schema");
const messageArgs_1 = require("../messageArgs");
const registry_1 = require("../registry");
const reply_1 = require("../reply");
const contexts_1 = require("./contexts");
const failures_1 = require("./failures");
const messageTarget_1 = require("./messageTarget");
const gates_1 = require("./gates");
const pluginState_1 = require("./pluginState");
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
    const mwCtx = {
        kind: "command",
        plugin: resolved.plugin.name,
        path: resolved.path,
        guildId: interaction.guildId,
        userId: interaction.user.id,
        level: pass.level,
        interaction,
        replyPrivately: base.replyPrivately,
    };
    await guarded(rt, "command", resolved.plugin, resolved.path, `command /${resolved.path}`, pass, () => runChain(rt.options.middleware, mwCtx, () => (run ? run(ctx) : Promise.resolve())));
    return true;
}
/** The first prefix that matches, longest first so "!!" wins over "!". */
function matchPrefix(prefixes, content) {
    let best = null;
    for (const prefix of prefixes) {
        if (content.startsWith(prefix) && (best === null || prefix.length > best.length))
            best = prefix;
    }
    return best;
}
async function runMessageCommand(rt, message, target, lookup, prefix, rawArgs) {
    const { command, plugin, path } = lookup;
    const label = `${prefix}${command.name}`;
    const pass = await (0, gates_1.passGates)(rt, {
        interaction: target,
        plugin,
        path,
        label,
        level: command.level,
        cooldown: command.cooldown,
        premiumOnly: command.premiumOnly,
        guildOnly: command.guildOnly,
        botPermissions: command.botPermissions,
    });
    if (!pass)
        return;
    const base = (0, contexts_1.baseContext)(rt, plugin, { guildId: target.guildId, userId: target.user.id }, pass, (content) => (0, reply_1.safeReply)(target, content));
    const { args } = (0, messageArgs_1.parseMessageArgs)(rawArgs);
    const ctx = {
        ...base,
        message,
        commandName: command.name,
        matchedName: lookup.matchedName,
        prefix,
        args,
        rawArgs,
    };
    const mwCtx = {
        kind: "messageCommand",
        plugin: plugin.name,
        path,
        guildId: target.guildId,
        userId: target.user.id,
        level: pass.level,
        message,
        replyPrivately: base.replyPrivately,
    };
    await guarded(rt, "messageCommand", plugin, path, `messageCommand ${label}`, pass, () => runChain(rt.options.middleware, mwCtx, () => command.run(ctx)));
}
/** Finds the prefix, command (or alias) and argument text, or null when the message is not a command. */
function matchMessage(rt, message) {
    if (typeof message !== "object" || message === null || message.author?.bot)
        return null;
    const content = typeof message.content === "string" ? message.content : "";
    const prefix = matchPrefix(rt.options.prefixes, content);
    if (!prefix)
        return null;
    const after = content.slice(prefix.length);
    const space = after.search(/\s/);
    const typed = space < 0 ? after : after.slice(0, space);
    if (!typed)
        return null;
    const lookup = rt.registry.resolveMessageCommand(typed);
    if (!lookup)
        return null;
    return { prefix, lookup, rawArgs: space < 0 ? "" : after.slice(space + 1).trim() };
}
/** Run a text (prefix) command on a message. Returns false when it is not one of this framework's commands. */
async function dispatchMessage(rt, message) {
    const match = matchMessage(rt, message);
    if (!match)
        return false;
    await runMessageCommand(rt, message, (0, messageTarget_1.messageTarget)(message), match.lookup, match.prefix, match.rawArgs);
    return true;
}
/** dispatchMessage with the framework's own error reply. Non-commands are ignored before anything is read from them. */
async function handleMessage(rt, message) {
    const match = matchMessage(rt, message);
    if (!match)
        return false;
    let target;
    try {
        target = (0, messageTarget_1.messageTarget)(message);
    }
    catch (error) {
        rt.options.logger.error("Could not read a message for its text command:", error);
        return false;
    }
    return (0, failures_1.answerFailures)(rt.options, target, "message command", async () => {
        await runMessageCommand(rt, message, target, match.lookup, match.prefix, match.rawArgs);
        return true;
    });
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
    const mwCtx = {
        kind: "contextMenu",
        plugin: entry.plugin.name,
        path,
        guildId: interaction.guildId,
        userId: interaction.user.id,
        level: pass.level,
        interaction,
        replyPrivately: base.replyPrivately,
    };
    await guarded(rt, "contextMenu", entry.plugin, path, `contextMenu ${path}`, pass, () => runChain(rt.options.middleware, mwCtx, () => menu.run(ctx)));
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
        ownerId,
    });
    if (!pass)
        return true;
    const base = (0, contexts_1.interactionContext)(rt, entry.plugin, interaction, pass);
    const ctx = { ...base, interaction, args: parsed.args, version: parsed.version };
    const mwCtx = {
        kind: "component",
        plugin: entry.plugin.name,
        path,
        guildId: interaction.guildId,
        userId: interaction.user.id,
        level: pass.level,
        interaction,
        replyPrivately: base.replyPrivately,
    };
    await guarded(rt, "component", entry.plugin, path, `component ${path}`, pass, () => runChain(rt.options.middleware, mwCtx, () => component.run(ctx)));
    return true;
}
async function dispatchAutocomplete(rt, interaction) {
    const entry = rt.registry.command(interaction.commandName);
    if (!entry?.command.autocomplete)
        return false;
    const group = typeof interaction.options.getSubcommandGroup === "function" ? interaction.options.getSubcommandGroup(false) : null;
    const resolved = (0, registry_1.resolveEntry)(entry, interaction.options.getSubcommand(false), group);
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
    await entry.command.autocomplete(interaction, { config: config.values });
    return true;
}
