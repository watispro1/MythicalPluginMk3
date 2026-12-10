"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createConcurrencyLimiter = createConcurrencyLimiter;
exports.createTokenBucket = createTokenBucket;
function positiveWhole(name, value) {
    if (typeof value !== "number" || Number.isNaN(value))
        throw new TypeError(`${name} must be a number`);
    return Math.max(1, Math.floor(value));
}
/**
 * Runs at most `maxConcurrent` calls at once; the rest wait in order. Values
 * below 1 are raised to 1; a non-number throws (NaN used to block every call).
 */
function createConcurrencyLimiter(maxConcurrent) {
    const max = maxConcurrent === Infinity ? Infinity : positiveWhole("maxConcurrent", maxConcurrent);
    let active = 0;
    const queue = [];
    const acquire = () => {
        if (active < max) {
            active++;
            return Promise.resolve();
        }
        return new Promise((resolve) => queue.push(() => { active++; resolve(); }));
    };
    const release = () => {
        active = Math.max(0, active - 1);
        const next = queue.shift();
        if (next)
            next();
    };
    return {
        get active() { return active; },
        get max() { return max; },
        get pending() { return queue.length; },
        async run(fn) {
            if (typeof fn !== "function")
                throw new TypeError("run() needs a function");
            await acquire();
            try {
                return await fn();
            }
            finally {
                release();
            }
        },
    };
}
function createTokenBucket(options) {
    if (typeof options.capacity !== "number" || !Number.isFinite(options.capacity))
        throw new TypeError("capacity must be a finite number");
    const capacity = Math.max(1, options.capacity);
    if (typeof options.refillPerSecond !== "number" || Number.isNaN(options.refillPerSecond))
        throw new TypeError("refillPerSecond must be a number");
    const refillPerMs = Math.max(0, options.refillPerSecond) / 1000;
    const now = options.now ?? (() => Date.now());
    let tokens = capacity;
    let last = now();
    const refill = () => {
        const t = now();
        const elapsed = Math.max(0, t - last);
        if (elapsed > 0) {
            tokens = Math.min(capacity, tokens + elapsed * refillPerMs);
            last = t;
        }
    };
    const count = (n) => {
        if (typeof n !== "number" || !Number.isFinite(n) || n <= 0)
            throw new TypeError("tokens must be a positive number");
        return n;
    };
    return {
        available() {
            refill();
            return Math.floor(tokens);
        },
        take(n = 1) {
            const want = count(n);
            refill();
            if (tokens < want)
                return false;
            tokens -= want;
            return true;
        },
        msUntil(n = 1) {
            const want = count(n);
            refill();
            if (tokens >= want)
                return 0;
            if (want > capacity || refillPerMs === 0)
                return Infinity;
            return Math.ceil((want - tokens) / refillPerMs);
        },
    };
}
