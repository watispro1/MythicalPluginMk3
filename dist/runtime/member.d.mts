import type { MemberSnapshot } from "../permissions.mjs";
/** The interaction fields the framework reads to decide a member's level and cooldown bucket. */
export interface InteractionFacts {
    readonly user: {
        readonly id: string;
    };
    readonly guildId: string | null;
    readonly channelId: string | null;
    readonly memberPermissions: {
        readonly bitfield: bigint;
    } | null;
    /** A GuildMember (roles.cache) or the raw API member (roles: string[]). */
    readonly member?: unknown;
    readonly guild?: {
        readonly ownerId: string;
    } | null;
}
export declare function snapshotMember(interaction: InteractionFacts): MemberSnapshot;
