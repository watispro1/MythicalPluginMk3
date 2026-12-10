"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.safeReply = safeReply;
const discord_js_1 = require("discord.js");
/**
 * Tell the member something privately without ever throwing: a fresh reply,
 * an edit of a deferred one, or a follow-up when the interaction was already
 * answered (or deferred with deferUpdate). Mentions in `content` never ping. Returns false when Discord
 * refused all of it (an expired token, for example).
 */
async function safeReply(interaction, content) {
    const allowedMentions = { parse: [] };
    try {
        // After a component's deferUpdate() (deferred, ephemeral still null), editReply would
        // overwrite the message the button sits on, so a follow-up is sent instead.
        const deferredUpdate = interaction.deferred && interaction.ephemeral === null;
        if (interaction.replied || deferredUpdate) {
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
