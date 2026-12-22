import type { FrameworkLogger } from "./types.mjs";
export { createConcurrencyLimiter, createTokenBucket, type ConcurrencyLimiter, type TokenBucket } from "./rateLimit.mjs";
export type ScheduledJobKind = "once" | "interval";
export interface ScheduledJobRecord {
    readonly id: string;
    readonly kind: ScheduledJobKind;
    /** When the job runs next (ms since the epoch). Intervals move it forward after every run. */
    readonly runAt: number;
    readonly intervalMs?: number;
    readonly payload?: unknown;
}
export interface SchedulerStore {
    list(): Promise<readonly ScheduledJobRecord[]>;
    save(record: ScheduledJobRecord): Promise<void>;
    remove(id: string): Promise<void>;
}
export interface SchedulerOptions {
    readonly logger?: FrameworkLogger;
    readonly store?: SchedulerStore;
    /**
     * Whether a recurring job may start again while its previous run is still
     * going. Default true (the 0.3.0 behaviour); false skips that tick and logs it.
     */
    readonly allowOverlap?: boolean;
    /** Injectable clock for tests. */
    readonly now?: () => number;
    /** Injectable timer functions for tests; default global setTimeout/clearTimeout. */
    readonly timers?: SchedulerTimers;
}
export interface SchedulerTimers {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
}
export type JobHandler = (payload: unknown) => Promise<void> | void;
/** setTimeout can't wait longer than this (about 24.8 days); longer waits are split. */
export declare const MAX_TIMER_DELAY_MS = 2147483647;
/**
 * Lightweight, pluggable scheduler for delayed one-shot and recurring tasks.
 * Keeps no heavy cron engine; hosts can plug in any SchedulerStore for persistence.
 * Waits longer than setTimeout allows (about 24.8 days) are split into several
 * timers, so a 30-day reminder fires after 30 days rather than at once.
 */
export declare class Scheduler {
    private readonly jobs;
    /**
     * Bumped by every schedule and cancel of an id. A schedule whose store save
     * finishes after a later schedule or cancel of the same id gives way to it,
     * so a cancel() can't be undone by a save that was still in flight.
     */
    private readonly generations;
    private readonly cancelledAt;
    private readonly logger?;
    private readonly store?;
    private readonly allowOverlap;
    private readonly now;
    private readonly timers;
    constructor(options?: SchedulerOptions);
    /** Schedule a one-shot job after `delayMs` milliseconds. Replaces any existing job with the same id. */
    scheduleOnce(id: string, delayMs: number, handler: JobHandler, payload?: unknown): Promise<ScheduledJobRecord>;
    /** Schedule a recurring job every `intervalMs` milliseconds (minimum 10ms). */
    scheduleInterval(id: string, intervalMs: number, handler: JobHandler, payload?: unknown): Promise<ScheduledJobRecord>;
    /** Cancel a scheduled job and remove it from the store if present. */
    cancel(id: string): Promise<boolean>;
    private bump;
    /**
     * True when a later schedule or cancel of `id` happened while this one was
     * saving. After a cancel, the record this save just wrote is removed again.
     */
    private superseded;
    /** Restore persisted jobs from the configured store using `resolveHandler(id)`. Malformed records are skipped and logged. */
    restore(resolveHandler: (record: ScheduledJobRecord) => JobHandler | null | undefined): Promise<number>;
    /** Whether a job with this id is scheduled. */
    has(id: string): boolean;
    /** The record of a scheduled job, or undefined. */
    get(id: string): ScheduledJobRecord | undefined;
    /** How many jobs are scheduled. */
    get size(): number;
    list(): ScheduledJobRecord[];
    /** Stop every timer. Stored records are kept, so restore() can bring them back after a restart. */
    stopAll(): void;
    /** Set a timer for job.record.runAt, chaining timers when it is further away than setTimeout allows. */
    private arm;
    private clearTimer;
}
export declare function createScheduler(options?: SchedulerOptions): Scheduler;
