import type { FrameworkLogger } from "./types";
export type ScheduledJobKind = "once" | "interval";
export interface ScheduledJobRecord {
    readonly id: string;
    readonly kind: ScheduledJobKind;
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
}
export type JobHandler = (payload: unknown) => Promise<void> | void;
/**
 * Lightweight, pluggable scheduler for delayed one-shot and recurring tasks.
 * Keeps no heavy cron engine; hosts can plug in any SchedulerStore for persistence.
 */
export declare class Scheduler {
    private readonly jobs;
    private readonly logger?;
    private readonly store?;
    constructor(options?: SchedulerOptions);
    /** Schedule a one-shot job after `delayMs` milliseconds. Replaces any existing job with the same id. */
    scheduleOnce(id: string, delayMs: number, handler: JobHandler, payload?: unknown): Promise<ScheduledJobRecord>;
    /** Schedule a recurring job every `intervalMs` milliseconds (minimum 10ms). */
    scheduleInterval(id: string, intervalMs: number, handler: JobHandler, payload?: unknown): Promise<ScheduledJobRecord>;
    /** Cancel a scheduled job and remove it from the store if present. */
    cancel(id: string): Promise<boolean>;
    /** Restore persisted jobs from the configured store using `resolveHandler(id)`. */
    restore(resolveHandler: (record: ScheduledJobRecord) => JobHandler | null | undefined): Promise<number>;
    list(): ScheduledJobRecord[];
    stopAll(): void;
    private clearTimer;
}
export declare function createScheduler(options?: SchedulerOptions): Scheduler;
