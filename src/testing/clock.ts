/**
 * A small virtual clock for tests. Pass `clock.now` to createFramework({ now })
 * and `clock.now` + `clock` to createScheduler({ now, timers }), then call
 * advance() to move time forward without real waiting.
 */
export interface TestClock {
  /** Milliseconds since the epoch. */
  now(): number;
  /** Move time forward by `ms` and run every timer that becomes due, in order. */
  advance(ms: number): void;
  /** Timer function, shaped like setTimeout, for SchedulerOptions.timers. */
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** Timers waiting to run. */
  readonly pending: number;
}

const MAX_TIMERS_PER_ADVANCE = 10_000;

export function createTestClock(start = 0): TestClock {
  if (typeof start !== "number" || !Number.isFinite(start)) throw new TypeError("clock start must be a finite number of milliseconds");
  let current = start;
  let nextId = 1;
  const timers = new Map<number, { readonly runAt: number; readonly fn: () => void }>();

  const clearTimeout = (handle: unknown): void => {
    if (typeof handle === "number") timers.delete(handle);
  };

  return {
    now: () => current,
    setTimeout(fn, ms) {
      if (typeof fn !== "function") throw new TypeError("setTimeout needs a function");
      if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) throw new TypeError("setTimeout needs a delay in milliseconds, 0 or more");
      const id = nextId++;
      timers.set(id, { runAt: current + ms, fn });
      return id;
    },
    clearTimeout,
    advance(ms) {
      if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) throw new TypeError("advance needs a finite number of milliseconds, 0 or more");
      const target = current + ms;
      let fired = 0;
      for (;;) {
        let dueId: number | null = null;
        let dueAt = Infinity;
        for (const [id, timer] of timers) {
          if (timer.runAt <= target && (timer.runAt < dueAt || (timer.runAt === dueAt && (dueId === null || id < dueId)))) {
            dueId = id;
            dueAt = timer.runAt;
          }
        }
        if (dueId === null) break;
        if (++fired > MAX_TIMERS_PER_ADVANCE) throw new Error(`advance() ran more than ${MAX_TIMERS_PER_ADVANCE} timers; a timer is probably rescheduling itself with no delay`);
        const timer = timers.get(dueId)!;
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
