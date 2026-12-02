import type { MemberSnapshot } from "../permissions";

/** The interaction fields the framework reads to decide a member's level and cooldown bucket. */
export interface InteractionFacts {
  readonly user: { readonly id: string };
  readonly guildId: string | null;
  readonly channelId: string | null;
  readonly memberPermissions: { readonly bitfield: bigint } | null;
  /** A GuildMember (roles.cache) or the raw API member (roles: string[]). */
  readonly member?: unknown;
  readonly guild?: { readonly ownerId: string } | null;
}

function roleIdsOf(member: unknown): string[] {
  if (!member || typeof member !== "object" || !("roles" in member)) return [];
  const roles: unknown = member.roles;
  if (Array.isArray(roles)) return roles.filter((r): r is string => typeof r === "string");
  if (roles && typeof roles === "object" && "cache" in roles) {
    const cache: unknown = roles.cache;
    if (cache instanceof Map) return [...(cache as Map<string, unknown>).keys()];
  }
  return [];
}

export function snapshotMember(interaction: InteractionFacts): MemberSnapshot {
  return {
    userId: interaction.user.id,
    roleIds: interaction.guildId ? roleIdsOf(interaction.member) : [],
    permissions: interaction.guildId ? (interaction.memberPermissions?.bitfield ?? null) : null,
    isGuildOwner: Boolean(interaction.guildId && interaction.guild?.ownerId === interaction.user.id),
  };
}
