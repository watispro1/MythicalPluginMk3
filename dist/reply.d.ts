import { MessageFlags } from "discord.js";
/** The interaction surface safeReply touches; any command, button, menu or modal interaction fits. */
export interface Repliable {
    readonly replied: boolean;
    readonly deferred: boolean;
    /**
     * discord.js sets this when the interaction was answered with reply() or
     * deferReply(), and leaves it null after a component's deferUpdate().
     * Optional so hand-made interactions still fit.
     */
    readonly ephemeral?: boolean | null;
    reply(options: {
        content: string;
        flags: MessageFlags.Ephemeral;
        allowedMentions: {
            parse: [];
        };
    }): Promise<unknown>;
    followUp(options: {
        content: string;
        flags: MessageFlags.Ephemeral;
        allowedMentions: {
            parse: [];
        };
    }): Promise<unknown>;
    editReply(options: {
        content: string;
        allowedMentions: {
            parse: [];
        };
    }): Promise<unknown>;
}
/**
 * Tell the member something privately without ever throwing: a fresh reply,
 * an edit of a deferred one, or a follow-up when the interaction was already
 * answered (or deferred with deferUpdate). Mentions in `content` never ping. Returns false when Discord
 * refused all of it (an expired token, for example).
 */
export declare function safeReply(interaction: Repliable, content: string): Promise<boolean>;
