/** Who shares a cooldown: each user, everyone in a guild, everyone in a channel, or the whole bot. */
export type CooldownScope = "user" | "guild" | "channel" | "global";
export interface Cooldown {
    readonly ms: number;
    readonly scope?: CooldownScope;
}
/** A command or component's cooldown as written: milliseconds (per user) or the full object. */
export type CooldownInput = number | Cooldown;
export declare function normalizeCooldown(input: CooldownInput | undefined, fallbackMs: number): Required<Cooldown>;
export interface CooldownIds {
    readonly userId: string;
    readonly guildId: string | null;
    readonly channelId: string | null;
}
/** "ping:user:123". Outside a guild, guild and channel scopes fall back to the user so DMs never share a bucket. */
export declare function cooldownKey(path: string, scope: CooldownScope, ids: CooldownIds): string;
/** Storage backend for command, component and plugin cooldowns (in-memory by default, or Redis/custom). */
export interface CooldownStore {
    reserve(key: string, ms: number, now?: number): Promise<number | null> | number | null;
    release(key: string): Promise<void> | void;
    remaining(key: string, now?: number): Promise<number> | number;
    clear?(prefix?: string): Promise<number> | number;
    readonly size?: number;
}
/** In-memory cooldowns: key -> time the next use is allowed. */
export declare class CooldownTracker implements CooldownStore {
    private readonly until;
    private lastSweep;
    /**
     * Reserve a use. Returns the whole seconds left when still cooling down, else
     * null. The slot is taken before the handler runs, so two presses at once
     * can't both get through.
     */
    reserve(key: string, ms: number, now?: number): number | null;
    /** Give the use back, e.g. when the handler failed. */
    release(key: string): void;
    /** Milliseconds left on a cooldown, 0 when it is free. Doesn't start anything. */
    remaining(key: string, now?: number): number;
    /**
     * Forget cooldowns: all of them, or those whose key starts with `prefix`
     * ("ping:" for every bucket of /ping). Returns how many were removed.
     */
    clear(prefix?: string): number;
    get size(): number;
    private sweep;
}
