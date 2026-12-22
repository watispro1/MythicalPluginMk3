/**
 * Turns a discord.js Message into the reply and member facts that gates and
 * contexts already read from interactions, so message commands reuse the same
 * checks without a separate code path.
 */
import type { Message } from "discord.js";
import type { Repliable } from "../reply.mjs";
export interface MessageTarget extends Repliable {
    readonly user: {
        readonly id: string;
    };
    readonly guildId: string | null;
    readonly channelId: string | null;
    readonly memberPermissions: {
        readonly bitfield: bigint;
    } | null;
    readonly member: unknown;
    readonly guild: {
        readonly ownerId: string;
    } | null;
    readonly appPermissions?: {
        readonly bitfield: bigint;
    };
}
/**
 * The reply surface and member facts for one message. `reply()` answers the
 * command message and later replies go to the channel; mentions never ping.
 * Nothing is ever ephemeral, since text channels have no private messages.
 */
export declare function messageTarget(message: Message): MessageTarget;
