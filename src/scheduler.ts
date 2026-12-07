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

interface ActiveJob {
  readonly record: ScheduledJobRecord;
  readonly timer: ReturnType<typeof setTimeout>;
}

/**
 * Lightweight, pluggable scheduler for delayed one-shot and recurring tasks.
 * Keeps no heavy cron engine; hosts can plug in any SchedulerStore for persistence.
 */
export class Scheduler {
  private readonly jobs = new Map<string, ActiveJob>();
  private readonly logger?: FrameworkLogger;
  private readonly store?: SchedulerStore;

  constructor(options: SchedulerOptions = {}) {
    this.logger = options.logger;
    this.store = options.store;
  }

  /** Schedule a one-shot job after `delayMs` milliseconds. Replaces any existing job with the same id. */
  async scheduleOnce(id: string, delayMs: number, handler: JobHandler, payload?: unknown): Promise<ScheduledJobRecord> {
    this.clearTimer(id);
    const safeDelay = Math.max(0, Math.floor(delayMs));
    const record: ScheduledJobRecord = { id, kind: "once", runAt: Date.now() + safeDelay, payload };
    await this.store?.save(record);
    const timer = setTimeout(() => {
      this.jobs.delete(id);
      Promise.resolve()
        .then(() => handler(payload))
        .catch((err: unknown) => this.logger?.error(`Scheduled job "${id}" failed:`, err))
        .finally(() => { void this.store?.remove(id).catch(() => undefined); });
    }, safeDelay);
    timer.unref?.();
    this.jobs.set(id, { record, timer });
    return record;
  }

  /** Schedule a recurring job every `intervalMs` milliseconds (minimum 10ms). */
  async scheduleInterval(id: string, intervalMs: number, handler: JobHandler, payload?: unknown): Promise<ScheduledJobRecord> {
    this.clearTimer(id);
    const safeInterval = Math.max(10, Math.floor(intervalMs));
    const record: ScheduledJobRecord = { id, kind: "interval", runAt: Date.now() + safeInterval, intervalMs: safeInterval, payload };
    await this.store?.save(record);
    const timer = setInterval(() => {
      Promise.resolve()
        .then(() => handler(payload))
        .catch((err: unknown) => this.logger?.error(`Recurring job "${id}" failed:`, err));
    }, safeInterval);
    timer.unref?.();
    this.jobs.set(id, { record, timer });
    return record;
  }

  /** Cancel a scheduled job and remove it from the store if present. */
  async cancel(id: string): Promise<boolean> {
    const existed = this.clearTimer(id);
    await this.store?.remove(id);
    return existed;
  }

  /** Restore persisted jobs from the configured store using `resolveHandler(id)`. */
  async restore(resolveHandler: (record: ScheduledJobRecord) => JobHandler | null | undefined): Promise<number> {
    if (!this.store) return 0;
    const records = await this.store.list();
    let count = 0;
    const now = Date.now();
    for (const r of records) {
      const handler = resolveHandler(r);
      if (!handler) continue;
      if (r.kind === "interval" && r.intervalMs) {
        await this.scheduleInterval(r.id, r.intervalMs, handler, r.payload);
        count++;
      } else {
        await this.scheduleOnce(r.id, Math.max(0, r.runAt - now), handler, r.payload);
        count++;
      }
    }
    return count;
  }

  list(): ScheduledJobRecord[] {
    return Array.from(this.jobs.values(), (j) => j.record);
  }

  stopAll(): void {
    for (const id of Array.from(this.jobs.keys())) this.clearTimer(id);
  }

  private clearTimer(id: string): boolean {
    const active = this.jobs.get(id);
    if (!active) return false;
    if (active.record.kind === "interval") clearInterval(active.timer);
    else clearTimeout(active.timer);
    this.jobs.delete(id);
    return true;
  }
}

export function createScheduler(options?: SchedulerOptions): Scheduler {
  return new Scheduler(options);
}
