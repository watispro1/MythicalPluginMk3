"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildCommand = buildCommand;
exports.commandPayloads = commandPayloads;
exports.registerCommands = registerCommands;
/**
 * Slash-command payloads built from plugin definitions, and the REST calls
 * that register them globally or in one guild.
 */
const discord_js_1 = require("discord.js");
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
    const route = target.scope === "global" ? discord_js_1.Routes.applicationCommands(applicationId) : discord_js_1.Routes.applicationGuildCommands(applicationId, target.guildId);
    await rest.put(route, { body: payloads });
    return payloads.length;
}
