"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.snapshotMember = snapshotMember;
function roleIdsOf(member) {
    if (!member || typeof member !== "object" || !("roles" in member))
        return [];
    const roles = member.roles;
    if (Array.isArray(roles))
        return roles.filter((r) => typeof r === "string");
    if (roles && typeof roles === "object" && "cache" in roles) {
        const cache = roles.cache;
        if (cache instanceof Map)
            return [...cache.keys()];
    }
    return [];
}
function snapshotMember(interaction) {
    return {
        userId: interaction.user.id,
        roleIds: interaction.guildId ? roleIdsOf(interaction.member) : [],
        permissions: interaction.guildId ? (interaction.memberPermissions?.bitfield ?? null) : null,
        isGuildOwner: Boolean(interaction.guildId && interaction.guild?.ownerId === interaction.user.id),
    };
}
