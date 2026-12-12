/**
 * Permission levels: a number per member, worked out from their Discord
 * permissions and any per-guild overrides. Commands and components declare
 * the level they need; a guild can raise or lower that per command.
 *
 * Everything here is pure (bigint bitfields and ids), so it is tested without
 * Discord objects.
 */
import { type ConfigOf } from "./config/schema.mjs";
export declare const LEVELS: {
    readonly everyone: 0;
    readonly moderator: 50;
    readonly admin: 100;
    /** The guild owner. */
    readonly owner: 200;
    /** A bot owner from the framework options (developers of the bot itself). */
    readonly developer: 1000;
};
export type LevelName = keyof typeof LEVELS;
export type Level = LevelName | number;
export declare function levelValue(level: Level | undefined): number;
/** Which Discord permission bits grant the built-in levels. A member needs any one bit of a list. */
export interface LevelRules {
    readonly admin: readonly bigint[];
    readonly moderator: readonly bigint[];
}
export declare const DEFAULT_LEVEL_RULES: LevelRules;
/** The member facts a level depends on. */
export interface MemberSnapshot {
    readonly userId: string;
    readonly roleIds: readonly string[];
    /** Guild-wide permissions, or null outside a guild. */
    readonly permissions: bigint | null;
    readonly isGuildOwner: boolean;
}
/**
 * Per-guild overrides, stored like any plugin config under a reserved key.
 * `commands` keys are a command path ("ping", "tags add") or a component
 * ("plugin/handler"); the value is the level it needs in that guild.
 */
export declare const permissionOverrideSchema: {
    users: import("./index.mjs").Field<Readonly<Record<string, number>>>;
    roles: import("./index.mjs").Field<Readonly<Record<string, number>>>;
    commands: import("./index.mjs").Field<Readonly<Record<string, number>>>;
};
export type PermissionOverrides = ConfigOf<typeof permissionOverrideSchema>;
/** The store key permission overrides are saved under. Plugin names can't start with "_", so it never clashes. */
export declare const PERMISSIONS_STORE_KEY = "_permissions";
export declare const NO_OVERRIDES: PermissionOverrides;
/**
 * A member's level. Bot owners are always `developer`. A user override is
 * exact (it can lower a moderator too); otherwise the member gets the highest
 * of their Discord-derived level and their roles' overrides.
 */
export declare function memberLevel(member: MemberSnapshot, overrides?: PermissionOverrides, rules?: LevelRules, botOwnerIds?: readonly string[]): number;
/** The level a command or component needs in a guild: the most specific override, else what it declares. */
export declare function requiredLevel(path: string, declared: Level | undefined, overrides?: PermissionOverrides): number;
/** A level as words for replies: "moderator (50)". */
export declare function describeLevel(level: number): string;
