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
export declare function createTestClock(start?: number): TestClock;
