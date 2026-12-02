"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.safeReply = safeReply;
const discord_js_1 = require("discord.js");
/**
 * Tell the member something privately without ever throwing: a fresh reply,
 * an edit of a deferred one, or a follow-up when the interaction was already
 * answered. Mentions in `content` never ping. Returns false when Discord
 * refused all of it (an expired token, for example).
 */
async function safeReply(interaction, content) {
    const allowedMentions = { parse: [] };
    try {
        if (interaction.replied) {
            await interaction.followUp({ content, flags: discord_js_1.MessageFlags.Ephemeral, allowedMentions });
        }
        else if (interaction.deferred) {
            // editReply keeps the visibility deferReply chose; it takes no ephemeral flag.
            await interaction.editReply({ content, allowedMentions });
        }
        else {
            await interaction.reply({ content, flags: discord_js_1.MessageFlags.Ephemeral, allowedMentions });
        }
        return true;
    }
    catch {
        return false;
    }
}
