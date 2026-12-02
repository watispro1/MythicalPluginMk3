/**
 * Permission levels: a number per member, worked out from their Discord
 * permissions and any per-guild overrides. Commands and components declare
 * the level they need; a guild can raise or lower that per command.
 *
 * Everything here is pure (bigint bitfields and ids), so it is tested without
 * Discord objects.
 */
import { field, type ConfigOf } from "./config/schema";

export const LEVELS = {
  everyone: 0,
  moderator: 50,
  admin: 100,
  /** The guild owner. */
  owner: 200,
  /** A bot owner from the framework options (developers of the bot itself). */
  developer: 1000,
} as const;

export type LevelName = keyof typeof LEVELS;
export type Level = LevelName | number;

export function levelValue(level: Level | undefined): number {
  if (level === undefined) return LEVELS.everyone;
  return typeof level === "number" ? level : LEVELS[level];
}

/** Which Discord permission bits grant the built-in levels. A member needs any one bit of a list. */
export interface LevelRules {
  readonly admin: readonly bigint[];
  readonly moderator: readonly bigint[];
}

const BIT = {
  KickMembers: 1n << 1n,
  BanMembers: 1n << 2n,
  Administrator: 1n << 3n,
  ManageGuild: 1n << 5n,
  ManageMessages: 1n << 13n,
  ModerateMembers: 1n << 40n,
} as const;

export const DEFAULT_LEVEL_RULES: LevelRules = Object.freeze({
  admin: [BIT.Administrator, BIT.ManageGuild],
  moderator: [BIT.KickMembers, BIT.BanMembers, BIT.ManageMessages, BIT.ModerateMembers],
});

/** The member facts a level depends on. */
export interface MemberSnapshot {
  readonly userId: string;
  readonly roleIds: readonly string[];
  /** Guild-wide permissions, or null outside a guild. */
  readonly permissions: bigint | null;
  readonly isGuildOwner: boolean;
}

const LEVEL_FIELD = field.number(0, { min: 0, max: LEVELS.developer - 1, integer: true });
const SNOWFLAKE_KEY = /^\d{17,20}$/;
const COMMAND_KEY = /^[a-z0-9_-]{1,32}(?: [a-z0-9_-]{1,32}){0,2}$|^[a-z0-9-]{1,32}\/[a-z0-9_-]{1,32}$/;

/**
 * Per-guild overrides, stored like any plugin config under a reserved key.
 * `commands` keys are a command path ("ping", "tags add") or a component
 * ("plugin/handler"); the value is the level it needs in that guild.
 */
export const permissionOverrideSchema = {
  users: field.record(LEVEL_FIELD, {}, { maxEntries: 500, keyPattern: SNOWFLAKE_KEY }),
  roles: field.record(LEVEL_FIELD, {}, { maxEntries: 250, keyPattern: SNOWFLAKE_KEY }),
  commands: field.record(LEVEL_FIELD, {}, { maxEntries: 500, keyPattern: COMMAND_KEY }),
};

export type PermissionOverrides = ConfigOf<typeof permissionOverrideSchema>;

/** The store key permission overrides are saved under. Plugin names can't start with "_", so it never clashes. */
export const PERMISSIONS_STORE_KEY = "_permissions";

export const NO_OVERRIDES: PermissionOverrides = Object.freeze({ users: {}, roles: {}, commands: {} });

function own(record: Readonly<Record<string, number>>, key: string): number | undefined {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

function hasAny(permissions: bigint, bits: readonly bigint[]): boolean {
  return bits.some((bit) => (permissions & bit) === bit);
}

/**
 * A member's level. Bot owners are always `developer`. A user override is
 * exact (it can lower a moderator too); otherwise the member gets the highest
 * of their Discord-derived level and their roles' overrides.
 */
export function memberLevel(
  member: MemberSnapshot,
  overrides: PermissionOverrides = NO_OVERRIDES,
  rules: LevelRules = DEFAULT_LEVEL_RULES,
  botOwnerIds: readonly string[] = [],
): number {
  if (botOwnerIds.includes(member.userId)) return LEVELS.developer;
  if (member.isGuildOwner) return LEVELS.owner;
  const userOverride = own(overrides.users, member.userId);
  if (userOverride !== undefined) return userOverride;

  let level: number = LEVELS.everyone;
  const perms = member.permissions;
  if (perms !== null) {
    if (hasAny(perms, rules.admin)) level = LEVELS.admin;
    else if (hasAny(perms, rules.moderator)) level = LEVELS.moderator;
  }
  for (const roleId of member.roleIds) {
    const roleLevel = own(overrides.roles, roleId);
    if (roleLevel !== undefined && roleLevel > level) level = roleLevel;
  }
  return level;
}

/** The level a command or component needs in a guild: the most specific override, else what it declares. */
export function requiredLevel(path: string, declared: Level | undefined, overrides: PermissionOverrides = NO_OVERRIDES): number {
  const exact = own(overrides.commands, path);
  if (exact !== undefined) return exact;
  const top = path.includes(" ") ? own(overrides.commands, path.split(" ")[0] ?? "") : undefined;
  if (top !== undefined) return top;
  return levelValue(declared);
}

/** A level as words for replies: "moderator (50)". */
export function describeLevel(level: number): string {
  const named = (Object.entries(LEVELS) as Array<[LevelName, number]>).find(([, value]) => value === level);
  return named ? `${named[0]} (${level})` : `level ${level}`;
}
