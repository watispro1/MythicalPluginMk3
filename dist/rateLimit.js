"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createConcurrencyLimiter = createConcurrencyLimiter;
exports.createTokenBucket = createTokenBucket;
function createConcurrencyLimiter(maxConcurrent) {
    const max = Math.max(1, Math.floor(maxConcurrent));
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
        async run(fn) {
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
    const capacity = Math.max(1, options.capacity);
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
    return {
        available() {
            refill();
            return Math.floor(tokens);
        },
        take(count = 1) {
            refill();
            if (tokens < count)
                return false;
            tokens -= count;
            return true;
        },
    };
}
