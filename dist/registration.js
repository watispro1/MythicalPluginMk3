"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_SLASH_COMMANDS = void 0;
exports.commandPayloadHash = commandPayloadHash;
exports.buildCommand = buildCommand;
exports.commandPayloads = commandPayloads;
exports.registerCommands = registerCommands;
/**
 * Slash-command payloads built from plugin definitions, and the REST calls
 * that register them globally or in one guild.
 */
const discord_js_1 = require("discord.js");
const node_crypto_1 = require("node:crypto");
const errors_1 = require("./errors");
/** Discord's limit on chat-input commands per scope (global, or one guild). */
exports.MAX_SLASH_COMMANDS = 100;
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
            return sub.options ? sub.options(s) : s;
        });
    }
    return builder;
}
function commandPayloads(commands) {
    return commands.map((c) => buildCommand(c).toJSON());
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
    // Type 1 (or no type) is a slash command; user and message commands have limits of their own.
    const slash = payloads.filter((p) => p.type === undefined || Number(p.type) === 1).length;
    if (slash > exports.MAX_SLASH_COMMANDS) {
        throw new errors_1.FrameworkError("too_many_commands", `${slash} slash commands for one scope; Discord allows ${exports.MAX_SLASH_COMMANDS}`);
    }
    const route = target.scope === "global" ? discord_js_1.Routes.applicationCommands(applicationId) : discord_js_1.Routes.applicationGuildCommands(applicationId, target.guildId);
    await rest.put(route, { body: payloads });
    return payloads.length;
}
