"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_MESSAGE_CONTEXT_MENUS = exports.MAX_USER_CONTEXT_MENUS = exports.MAX_SLASH_COMMANDS = void 0;
exports.commandPayloadHash = commandPayloadHash;
exports.buildCommand = buildCommand;
exports.buildContextMenu = buildContextMenu;
exports.commandPayloads = commandPayloads;
exports.contextMenuPayloads = contextMenuPayloads;
exports.diffCommands = diffCommands;
exports.registerCommands = registerCommands;
exports.syncCommands = syncCommands;
/**
 * Slash-command payloads built from plugin definitions, and the REST calls
 * that register them globally or in one guild.
 */
const discord_js_1 = require("discord.js");
const node_crypto_1 = require("node:crypto");
const errors_1 = require("./errors");
/** Discord's limit on chat-input commands per scope (global, or one guild). */
exports.MAX_SLASH_COMMANDS = 100;
/** Discord's limit on user context menu commands per scope. */
exports.MAX_USER_CONTEXT_MENUS = 5;
/** Discord's limit on message context menu commands per scope. */
exports.MAX_MESSAGE_CONTEXT_MENUS = 5;
const SNOWFLAKE = /^\d{17,20}$/;
/** JSON with object keys sorted, so the same commands always give the same text. */
function canonical(value) {
    if (Array.isArray(value))
        return `[${value.map(canonical).join(",")}]`;
    if (value && typeof value === "object") {
        const entries = Object.entries(value)
            .filter(([, v]) => v !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
    }
    return typeof value === "bigint" ? JSON.stringify(value.toString()) : (JSON.stringify(value) ?? "null");
}
/**
 * A short, stable fingerprint of a set of command payloads (sha256, hex). Store
 * it after registering and compare on the next start: when it is the same,
 * skip registerCommands and stay clear of Discord's registration rate limit.
 * Command order doesn't change it.
 */
function commandPayloadHash(payloads) {
    const sorted = payloads.map(canonical).sort();
    return (0, node_crypto_1.createHash)("sha256").update(`[${sorted.join(",")}]`).digest("hex");
}
/** The builder for one command definition. Hosts that keep their own loader can register this directly. */
function buildCommand(command) {
    const builder = new discord_js_1.SlashCommandBuilder().setName(command.name).setDescription(command.description);
    if (command.nameLocalizations)
        builder.setNameLocalizations(command.nameLocalizations);
    if (command.descriptionLocalizations)
        builder.setDescriptionLocalizations(command.descriptionLocalizations);
    if (command.guildOnly)
        builder.setContexts(discord_js_1.InteractionContextType.Guild);
    if (command.defaultMemberPermissions !== undefined) {
        builder.setDefaultMemberPermissions(command.defaultMemberPermissions);
    }
    if (command.options)
        command.options(builder);
    for (const sub of command.subcommands ?? []) {
        builder.addSubcommand((s) => {
            s.setName(sub.name).setDescription(sub.description);
            if (sub.nameLocalizations)
                s.setNameLocalizations(sub.nameLocalizations);
            if (sub.descriptionLocalizations)
                s.setDescriptionLocalizations(sub.descriptionLocalizations);
            return sub.options ? sub.options(s) : s;
        });
    }
    for (const group of command.subcommandGroups ?? []) {
        builder.addSubcommandGroup((g) => {
            g.setName(group.name).setDescription(group.description);
            if (group.nameLocalizations)
                g.setNameLocalizations(group.nameLocalizations);
            if (group.descriptionLocalizations)
                g.setDescriptionLocalizations(group.descriptionLocalizations);
            for (const sub of group.subcommands) {
                g.addSubcommand((s) => {
                    s.setName(sub.name).setDescription(sub.description);
                    if (sub.nameLocalizations)
                        s.setNameLocalizations(sub.nameLocalizations);
                    if (sub.descriptionLocalizations)
                        s.setDescriptionLocalizations(sub.descriptionLocalizations);
                    return sub.options ? sub.options(s) : s;
                });
            }
            return g;
        });
    }
    return builder;
}
/** The builder for one user or message context menu command. */
function buildContextMenu(menu) {
    const builder = new discord_js_1.ContextMenuCommandBuilder()
        .setName(menu.name)
        .setType(menu.kind === "user" ? discord_js_1.ApplicationCommandType.User : discord_js_1.ApplicationCommandType.Message);
    if (menu.nameLocalizations)
        builder.setNameLocalizations(menu.nameLocalizations);
    if (menu.guildOnly)
        builder.setContexts(discord_js_1.InteractionContextType.Guild);
    if (menu.defaultMemberPermissions !== undefined) {
        builder.setDefaultMemberPermissions(menu.defaultMemberPermissions);
    }
    return builder;
}
function commandPayloads(commands) {
    return commands.map((c) => buildCommand(c).toJSON());
}
function contextMenuPayloads(menus) {
    return menus.map((m) => buildContextMenu(m).toJSON());
}
function payloadKey(payload) {
    const p = payload;
    const type = p?.type === undefined ? 1 : Number(p.type);
    const name = typeof p?.name === "string" ? p.name : "";
    return type === 1 ? name : `${type === 2 ? "user" : type === 3 ? "message" : String(type)}:${name}`;
}
const SERVER_ONLY_FIELDS = new Set(["id", "application_id", "version", "guild_id", "default_permission", "handler"]);
/** Strips Discord server-assigned and default-valued fields so remote GET responses compare cleanly with local payloads. */
function normalizeCommandPayload(payload) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload))
        return payload;
    const src = payload;
    const out = {};
    for (const [key, value] of Object.entries(src)) {
        if (SERVER_ONLY_FIELDS.has(key))
            continue;
        if (value === undefined)
            continue;
        if (key === "default_member_permissions" && value === null)
            continue;
        if (key === "dm_permission")
            continue;
        if (key === "nsfw" && value === false)
            continue;
        if (key === "options" && Array.isArray(value) && value.length === 0)
            continue;
        out[key] = value;
    }
    if (out["type"] === undefined)
        out["type"] = 1;
    return out;
}
/**
 * Compares two sets of command payloads by (type, name) and canonical JSON so
 * a host can log what changed before calling registerCommands().
 */
function diffCommands(previous, next) {
    const prevMap = new Map();
    for (const p of previous)
        prevMap.set(payloadKey(p), canonical(normalizeCommandPayload(p)));
    const nextMap = new Map();
    for (const p of next)
        nextMap.set(payloadKey(p), canonical(normalizeCommandPayload(p)));
    const added = [];
    const changed = [];
    const unchanged = [];
    const removed = [];
    for (const [key, body] of nextMap) {
        const old = prevMap.get(key);
        if (old === undefined)
            added.push(key);
        else if (old !== body)
            changed.push(key);
        else
            unchanged.push(key);
    }
    for (const key of prevMap.keys()) {
        if (!nextMap.has(key))
            removed.push(key);
    }
    return { added: added.sort(), removed: removed.sort(), changed: changed.sort(), unchanged: unchanged.sort() };
}
/**
 * Replace the application's commands in one scope with `payloads`. Discord
 * shows a command twice when it is registered both globally and in a guild,
 * so register each command in one scope only.
 */
async function registerCommands(rest, applicationId, payloads, target) {
    if (typeof applicationId !== "string" || !SNOWFLAKE.test(applicationId))
        throw new TypeError(`registerCommands: invalid application id ${String(applicationId)}`);
    if (target.scope === "guild" && (typeof target.guildId !== "string" || !SNOWFLAKE.test(target.guildId))) {
        throw new TypeError(`registerCommands: invalid guild id ${String(target.guildId)}`);
    }
    let slash = 0;
    let userMenus = 0;
    let messageMenus = 0;
    for (const p of payloads) {
        const type = p.type === undefined ? 1 : Number(p.type);
        if (type === 1)
            slash += 1;
        else if (type === 2)
            userMenus += 1;
        else if (type === 3)
            messageMenus += 1;
    }
    if (slash > exports.MAX_SLASH_COMMANDS) {
        throw new errors_1.FrameworkError("too_many_commands", `${slash} slash commands for one scope; Discord allows ${exports.MAX_SLASH_COMMANDS}`);
    }
    if (userMenus > exports.MAX_USER_CONTEXT_MENUS) {
        throw new errors_1.FrameworkError("too_many_commands", `${userMenus} user context menu commands for one scope; Discord allows ${exports.MAX_USER_CONTEXT_MENUS}`);
    }
    if (messageMenus > exports.MAX_MESSAGE_CONTEXT_MENUS) {
        throw new errors_1.FrameworkError("too_many_commands", `${messageMenus} message context menu commands for one scope; Discord allows ${exports.MAX_MESSAGE_CONTEXT_MENUS}`);
    }
    const route = target.scope === "global" ? discord_js_1.Routes.applicationCommands(applicationId) : discord_js_1.Routes.applicationGuildCommands(applicationId, target.guildId);
    await rest.put(route, { body: payloads });
    return payloads.length;
}
/**
 * Smart command registration: hashes `payloads`, optionally computes a diff
 * against `previousPayloads`, and skips the Discord REST PUT when nothing
 * changed (avoiding Discord's command registration rate limits).
 */
async function syncCommands(rest, applicationId, payloads, target, options = {}) {
    const hash = commandPayloadHash(payloads);
    const diff = options.previousPayloads ? diffCommands(options.previousPayloads, payloads) : null;
    const unchangedByHash = !options.force && options.previousHash !== undefined && options.previousHash !== null && options.previousHash === hash;
    const unchangedByDiff = !options.force && diff !== null && diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0;
    if (unchangedByHash || unchangedByDiff) {
        return { registered: false, count: payloads.length, hash, diff };
    }
    const count = await registerCommands(rest, applicationId, payloads, target);
    return { registered: true, count, hash, diff };
}
