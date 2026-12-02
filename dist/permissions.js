"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NO_OVERRIDES = exports.PERMISSIONS_STORE_KEY = exports.permissionOverrideSchema = exports.DEFAULT_LEVEL_RULES = exports.LEVELS = void 0;
exports.levelValue = levelValue;
exports.memberLevel = memberLevel;
exports.requiredLevel = requiredLevel;
exports.describeLevel = describeLevel;
/**
 * Permission levels: a number per member, worked out from their Discord
 * permissions and any per-guild overrides. Commands and components declare
 * the level they need; a guild can raise or lower that per command.
 *
 * Everything here is pure (bigint bitfields and ids), so it is tested without
 * Discord objects.
 */
const schema_1 = require("./config/schema");
exports.LEVELS = {
    everyone: 0,
    moderator: 50,
    admin: 100,
    /** The guild owner. */
    owner: 200,
    /** A bot owner from the framework options (developers of the bot itself). */
    developer: 1000,
};
function levelValue(level) {
    if (level === undefined)
        return exports.LEVELS.everyone;
    return typeof level === "number" ? level : exports.LEVELS[level];
}
const BIT = {
    KickMembers: 1n << 1n,
    BanMembers: 1n << 2n,
    Administrator: 1n << 3n,
    ManageGuild: 1n << 5n,
    ManageMessages: 1n << 13n,
    ModerateMembers: 1n << 40n,
};
exports.DEFAULT_LEVEL_RULES = Object.freeze({
    admin: [BIT.Administrator, BIT.ManageGuild],
    moderator: [BIT.KickMembers, BIT.BanMembers, BIT.ManageMessages, BIT.ModerateMembers],
});
const LEVEL_FIELD = schema_1.field.number(0, { min: 0, max: exports.LEVELS.developer - 1, integer: true });
const SNOWFLAKE_KEY = /^\d{17,20}$/;
const COMMAND_KEY = /^[a-z0-9_-]{1,32}(?: [a-z0-9_-]{1,32}){0,2}$|^[a-z0-9-]{1,32}\/[a-z0-9_-]{1,32}$/;
/**
 * Per-guild overrides, stored like any plugin config under a reserved key.
 * `commands` keys are a command path ("ping", "tags add") or a component
 * ("plugin/handler"); the value is the level it needs in that guild.
 */
exports.permissionOverrideSchema = {
    users: schema_1.field.record(LEVEL_FIELD, {}, { maxEntries: 500, keyPattern: SNOWFLAKE_KEY }),
    roles: schema_1.field.record(LEVEL_FIELD, {}, { maxEntries: 250, keyPattern: SNOWFLAKE_KEY }),
    commands: schema_1.field.record(LEVEL_FIELD, {}, { maxEntries: 500, keyPattern: COMMAND_KEY }),
};
/** The store key permission overrides are saved under. Plugin names can't start with "_", so it never clashes. */
exports.PERMISSIONS_STORE_KEY = "_permissions";
exports.NO_OVERRIDES = Object.freeze({ users: {}, roles: {}, commands: {} });
function own(record, key) {
    return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}
function hasAny(permissions, bits) {
    return bits.some((bit) => (permissions & bit) === bit);
}
/**
 * A member's level. Bot owners are always `developer`. A user override is
 * exact (it can lower a moderator too); otherwise the member gets the highest
 * of their Discord-derived level and their roles' overrides.
 */
function memberLevel(member, overrides = exports.NO_OVERRIDES, rules = exports.DEFAULT_LEVEL_RULES, botOwnerIds = []) {
    if (botOwnerIds.includes(member.userId))
        return exports.LEVELS.developer;
    if (member.isGuildOwner)
        return exports.LEVELS.owner;
    const userOverride = own(overrides.users, member.userId);
    if (userOverride !== undefined)
        return userOverride;
    let level = exports.LEVELS.everyone;
    const perms = member.permissions;
    if (perms !== null) {
        if (hasAny(perms, rules.admin))
            level = exports.LEVELS.admin;
        else if (hasAny(perms, rules.moderator))
            level = exports.LEVELS.moderator;
    }
    for (const roleId of member.roleIds) {
        const roleLevel = own(overrides.roles, roleId);
        if (roleLevel !== undefined && roleLevel > level)
            level = roleLevel;
    }
    return level;
}
/** The level a command or component needs in a guild: the most specific override, else what it declares. */
function requiredLevel(path, declared, overrides = exports.NO_OVERRIDES) {
    const exact = own(overrides.commands, path);
    if (exact !== undefined)
        return exact;
    const top = path.includes(" ") ? own(overrides.commands, path.split(" ")[0] ?? "") : undefined;
    if (top !== undefined)
        return top;
    return levelValue(declared);
}
/** A level as words for replies: "moderator (50)". */
function describeLevel(level) {
    const named = Object.entries(exports.LEVELS).find(([, value]) => value === level);
    return named ? `${named[0]} (${level})` : `level ${level}`;
}
