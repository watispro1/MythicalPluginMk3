/** Who shares a cooldown: each user, everyone in a guild, everyone in a channel, or the whole bot. */
export type CooldownScope = "user" | "guild" | "channel" | "global";

export interface Cooldown {
  readonly ms: number;
  readonly scope?: CooldownScope;
}

/** A command or component's cooldown as written: milliseconds (per user) or the full object. */
export type CooldownInput = number | Cooldown;

export function normalizeCooldown(input: CooldownInput | undefined, fallbackMs: number): Required<Cooldown> {
  if (input === undefined) return { ms: fallbackMs, scope: "user" };
  if (typeof input === "number") return { ms: input, scope: "user" };
  return { ms: input.ms, scope: input.scope ?? "user" };
}

export interface CooldownIds {
  readonly userId: string;
  readonly guildId: string | null;
  readonly channelId: string | null;
}

/** "ping:user:123". Outside a guild, guild and channel scopes fall back to the user so DMs never share a bucket. */
export function cooldownKey(path: string, scope: CooldownScope, ids: CooldownIds): string {
  switch (scope) {
    case "global":
      return `${path}:global`;
    case "guild":
      return ids.guildId ? `${path}:guild:${ids.guildId}` : `${path}:user:${ids.userId}`;
    case "channel":
      return ids.channelId && ids.guildId ? `${path}:channel:${ids.channelId}` : `${path}:user:${ids.userId}`;
    case "user":
      return `${path}:user:${ids.userId}`;
  }
}

/** Storage backend for command, component and plugin cooldowns (in-memory by default, or Redis/custom). */
export interface CooldownStore {
  reserve(key: string, ms: number, now?: number): Promise<number | null> | number | null;
  release(key: string): Promise<void> | void;
  remaining(key: string, now?: number): Promise<number> | number;
  clear?(prefix?: string): Promise<number> | number;
  readonly size?: number;
}

const SWEEP_INTERVAL_MS = 60_000;

/** In-memory cooldowns: key -> time the next use is allowed. */
export class CooldownTracker implements CooldownStore {
  private readonly until = new Map<string, number>();
  private lastSweep = 0;

  /**
   * Reserve a use. Returns the whole seconds left when still cooling down, else
   * null. The slot is taken before the handler runs, so two presses at once
   * can't both get through.
   */
  reserve(key: string, ms: number, now = Date.now()): number | null {
    if (ms <= 0) return null;
    this.sweep(now);
    const expiresAt = this.until.get(key);
    if (expiresAt !== undefined && now < expiresAt) return Math.max(1, Math.ceil((expiresAt - now) / 1000));
    this.until.set(key, now + ms);
    return null;
  }

  /** Give the use back, e.g. when the handler failed. */
  release(key: string): void {
    this.until.delete(key);
  }

  /** Milliseconds left on a cooldown, 0 when it is free. Doesn't start anything. */
  remaining(key: string, now = Date.now()): number {
    const expiresAt = this.until.get(key);
    return expiresAt === undefined ? 0 : Math.max(0, expiresAt - now);
  }

  /**
   * Forget cooldowns: all of them, or those whose key starts with `prefix`
   * ("ping:" for every bucket of /ping). Returns how many were removed.
   */
  clear(prefix?: string): number {
    if (prefix === undefined) {
      const count = this.until.size;
      this.until.clear();
      return count;
    }
    let count = 0;
    for (const key of [...this.until.keys()]) {
      if (key.startsWith(prefix)) {
        this.until.delete(key);
        count++;
      }
    }
    return count;
  }

  get size(): number {
    return this.until.size;
  }

  private sweep(now: number): void {
    if (now - this.lastSweep < SWEEP_INTERVAL_MS) return;
    this.lastSweep = now;
    for (const [key, expiresAt] of this.until) if (expiresAt <= now) this.until.delete(key);
  }
}
