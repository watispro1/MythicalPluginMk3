import { MessageFlags } from "discord.js";

/** The interaction surface safeReply touches; any command, button, menu or modal interaction fits. */
export interface Repliable {
  readonly replied: boolean;
  readonly deferred: boolean;
  reply(options: { content: string; flags: MessageFlags.Ephemeral; allowedMentions: { parse: [] } }): Promise<unknown>;
  followUp(options: { content: string; flags: MessageFlags.Ephemeral; allowedMentions: { parse: [] } }): Promise<unknown>;
  editReply(options: { content: string; allowedMentions: { parse: [] } }): Promise<unknown>;
}

/**
 * Tell the member something privately without ever throwing: a fresh reply,
 * an edit of a deferred one, or a follow-up when the interaction was already
 * answered. Mentions in `content` never ping. Returns false when Discord
 * refused all of it (an expired token, for example).
 */
export async function safeReply(interaction: Repliable, content: string): Promise<boolean> {
  const allowedMentions = { parse: [] as [] };
  try {
    if (interaction.replied) {
      await interaction.followUp({ content, flags: MessageFlags.Ephemeral, allowedMentions });
    } else if (interaction.deferred) {
      // editReply keeps the visibility deferReply chose; it takes no ephemeral flag.
      await interaction.editReply({ content, allowedMentions });
    } else {
      await interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions });
    }
    return true;
  } catch {
    return false;
  }
}
