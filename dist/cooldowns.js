"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CooldownTracker = void 0;
exports.normalizeCooldown = normalizeCooldown;
exports.cooldownKey = cooldownKey;
function normalizeCooldown(input, fallbackMs) {
    if (input === undefined)
        return { ms: fallbackMs, scope: "user" };
    if (typeof input === "number")
        return { ms: input, scope: "user" };
    return { ms: input.ms, scope: input.scope ?? "user" };
}
/** "ping:user:123". Outside a guild, guild and channel scopes fall back to the user so DMs never share a bucket. */
function cooldownKey(path, scope, ids) {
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
const SWEEP_INTERVAL_MS = 60_000;
/** In-memory cooldowns: key -> time the next use is allowed. */
class CooldownTracker {
    until = new Map();
    lastSweep = 0;
    /**
     * Reserve a use. Returns the whole seconds left when still cooling down, else
     * null. The slot is taken before the handler runs, so two presses at once
     * can't both get through.
     */
    reserve(key, ms, now = Date.now()) {
        if (ms <= 0)
            return null;
        this.sweep(now);
        const expiresAt = this.until.get(key);
        if (expiresAt !== undefined && now < expiresAt)
            return Math.max(1, Math.ceil((expiresAt - now) / 1000));
        this.until.set(key, now + ms);
        return null;
    }
    /** Give the use back, e.g. when the handler failed. */
    release(key) {
        this.until.delete(key);
    }
    /** Milliseconds left on a cooldown, 0 when it is free. Doesn't start anything. */
    remaining(key, now = Date.now()) {
        const expiresAt = this.until.get(key);
        return expiresAt === undefined ? 0 : Math.max(0, expiresAt - now);
    }
    /**
     * Forget cooldowns: all of them, or those whose key starts with `prefix`
     * ("ping:" for every bucket of /ping). Returns how many were removed.
     */
    clear(prefix) {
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
    get size() {
        return this.until.size;
    }
    sweep(now) {
        if (now - this.lastSweep < SWEEP_INTERVAL_MS)
            return;
        this.lastSweep = now;
        for (const [key, expiresAt] of this.until)
            if (expiresAt <= now)
                this.until.delete(key);
    }
}
exports.CooldownTracker = CooldownTracker;
