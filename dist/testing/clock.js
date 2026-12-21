"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createTestClock = createTestClock;
const MAX_TIMERS_PER_ADVANCE = 10_000;
function createTestClock(start = 0) {
    if (typeof start !== "number" || !Number.isFinite(start))
        throw new TypeError("clock start must be a finite number of milliseconds");
    let current = start;
    let nextId = 1;
    const timers = new Map();
    const clearTimeout = (handle) => {
        if (typeof handle === "number")
            timers.delete(handle);
    };
    return {
        now: () => current,
        setTimeout(fn, ms) {
            if (typeof fn !== "function")
                throw new TypeError("setTimeout needs a function");
            if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0)
                throw new TypeError("setTimeout needs a delay in milliseconds, 0 or more");
            const id = nextId++;
            timers.set(id, { runAt: current + ms, fn });
            return id;
        },
        clearTimeout,
        advance(ms) {
            if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0)
                throw new TypeError("advance needs a finite number of milliseconds, 0 or more");
            const target = current + ms;
            let fired = 0;
            for (;;) {
                let dueId = null;
                let dueAt = Infinity;
                for (const [id, timer] of timers) {
                    if (timer.runAt <= target && (timer.runAt < dueAt || (timer.runAt === dueAt && (dueId === null || id < dueId)))) {
                        dueId = id;
                        dueAt = timer.runAt;
                    }
                }
                if (dueId === null)
                    break;
                if (++fired > MAX_TIMERS_PER_ADVANCE)
                    throw new Error(`advance() ran more than ${MAX_TIMERS_PER_ADVANCE} timers; a timer is probably rescheduling itself with no delay`);
                const timer = timers.get(dueId);
                timers.delete(dueId);
                current = dueAt;
                timer.fn();
            }
            current = target;
        },
        get pending() {
            return timers.size;
        },
    };
}
