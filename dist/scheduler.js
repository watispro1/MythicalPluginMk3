"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Scheduler = exports.MAX_TIMER_DELAY_MS = exports.createTokenBucket = exports.createConcurrencyLimiter = void 0;
exports.createScheduler = createScheduler;
var rateLimit_1 = require("./rateLimit");
Object.defineProperty(exports, "createConcurrencyLimiter", { enumerable: true, get: function () { return rateLimit_1.createConcurrencyLimiter; } });
Object.defineProperty(exports, "createTokenBucket", { enumerable: true, get: function () { return rateLimit_1.createTokenBucket; } });
/** setTimeout can't wait longer than this (about 24.8 days); longer waits are split. */
exports.MAX_TIMER_DELAY_MS = 2_147_483_647;
const MIN_INTERVAL_MS = 10;
function checkId(id) {
    if (typeof id !== "string" || !id.trim())
        throw new TypeError("A scheduled job needs a non-empty string id");
}
function checkMs(name, ms) {
    if (typeof ms !== "number" || !Number.isFinite(ms))
        throw new TypeError(`${name} must be a finite number of milliseconds`);
}
/**
 * Lightweight, pluggable scheduler for delayed one-shot and recurring tasks.
 * Keeps no heavy cron engine; hosts can plug in any SchedulerStore for persistence.
 * Waits longer than setTimeout allows (about 24.8 days) are split into several
 * timers, so a 30-day reminder fires after 30 days rather than at once.
 */
class Scheduler {
    jobs = new Map();
    /**
     * Bumped by every schedule and cancel of an id. A schedule whose store save
     * finishes after a later schedule or cancel of the same id gives way to it,
     * so a cancel() can't be undone by a save that was still in flight.
     */
    generations = new Map();
    cancelledAt = new Map();
    logger;
    store;
    allowOverlap;
    now;
    timers;
    constructor(options = {}) {
        this.logger = options.logger;
        this.store = options.store;
        this.allowOverlap = options.allowOverlap ?? true;
        this.now = options.now ?? Date.now;
        this.timers = options.timers ?? {
            setTimeout: (fn, ms) => setTimeout(fn, ms),
            clearTimeout: (handle) => clearTimeout(handle),
        };
    }
    /** Schedule a one-shot job after `delayMs` milliseconds. Replaces any existing job with the same id. */
    async scheduleOnce(id, delayMs, handler, payload) {
        checkId(id);
        checkMs("delayMs", delayMs);
        if (typeof handler !== "function")
            throw new TypeError("handler must be a function");
        const safeDelay = Math.max(0, Math.floor(delayMs));
        const record = { id, kind: "once", runAt: this.now() + safeDelay, payload };
        this.clearTimer(id);
        const gen = this.bump(id);
        await this.store?.save(record);
        if (await this.superseded(id, gen))
            return record;
        // Cleared again: another schedule for this id may have started while the save was in flight.
        this.clearTimer(id);
        const job = { record, timer: null, running: false };
        this.jobs.set(id, job);
        this.arm(job, () => {
            this.jobs.delete(id);
            Promise.resolve()
                .then(() => handler(payload))
                .catch((err) => this.logger?.error(`Scheduled job "${id}" failed:`, err))
                .finally(() => {
                // A handler that scheduled the same id again owns the stored record now.
                if (this.jobs.has(id))
                    return;
                void this.store?.remove(id).catch((err) => this.logger?.warn(`Could not remove finished job "${id}" from the store:`, err));
            });
        });
        return record;
    }
    /** Schedule a recurring job every `intervalMs` milliseconds (minimum 10ms). */
    async scheduleInterval(id, intervalMs, handler, payload) {
        checkId(id);
        checkMs("intervalMs", intervalMs);
        if (typeof handler !== "function")
            throw new TypeError("handler must be a function");
        const safeInterval = Math.max(MIN_INTERVAL_MS, Math.floor(intervalMs));
        const record = { id, kind: "interval", runAt: this.now() + safeInterval, intervalMs: safeInterval, payload };
        this.clearTimer(id);
        const gen = this.bump(id);
        await this.store?.save(record);
        if (await this.superseded(id, gen))
            return record;
        this.clearTimer(id);
        const job = { record, timer: null, running: false };
        this.jobs.set(id, job);
        const tick = () => {
            if (this.jobs.get(id) !== job)
                return;
            job.record = { ...job.record, runAt: this.now() + safeInterval };
            this.arm(job, tick);
            if (job.running && !this.allowOverlap) {
                this.logger?.warn(`Recurring job "${id}" is still running; skipped this run.`);
                return;
            }
            job.running = true;
            Promise.resolve()
                .then(() => handler(payload))
                .catch((err) => this.logger?.error(`Recurring job "${id}" failed:`, err))
                .finally(() => {
                job.running = false;
            });
        };
        this.arm(job, tick);
        return record;
    }
    /** Cancel a scheduled job and remove it from the store if present. */
    async cancel(id) {
        const existed = this.clearTimer(id);
        this.cancelledAt.set(id, this.bump(id));
        await this.store?.remove(id);
        return existed;
    }
    bump(id) {
        const gen = (this.generations.get(id) ?? 0) + 1;
        this.generations.set(id, gen);
        return gen;
    }
    /**
     * True when a later schedule or cancel of `id` happened while this one was
     * saving. After a cancel, the record this save just wrote is removed again.
     */
    async superseded(id, gen) {
        const latest = this.generations.get(id);
        if (latest === gen)
            return false;
        if (latest !== undefined && this.cancelledAt.get(id) === latest) {
            await this.store?.remove(id).catch((err) => this.logger?.warn(`Could not remove cancelled job "${id}" from the store:`, err));
        }
        return true;
    }
    /** Restore persisted jobs from the configured store using `resolveHandler(id)`. Malformed records are skipped and logged. */
    async restore(resolveHandler) {
        if (!this.store)
            return 0;
        const records = await this.store.list();
        let count = 0;
        const now = this.now();
        for (const r of records) {
            if (!r || typeof r.id !== "string" || !r.id.trim() || (r.kind !== "once" && r.kind !== "interval")) {
                this.logger?.warn("Skipped a malformed scheduled job record:", r);
                continue;
            }
            const handler = resolveHandler(r);
            if (!handler)
                continue;
            if (r.kind === "interval" && typeof r.intervalMs === "number" && Number.isFinite(r.intervalMs) && r.intervalMs > 0) {
                await this.scheduleInterval(r.id, r.intervalMs, handler, r.payload);
            }
            else {
                const runAt = typeof r.runAt === "number" && Number.isFinite(r.runAt) ? r.runAt : now;
                await this.scheduleOnce(r.id, Math.max(0, runAt - now), handler, r.payload);
            }
            count++;
        }
        return count;
    }
    /** Whether a job with this id is scheduled. */
    has(id) {
        return this.jobs.has(id);
    }
    /** The record of a scheduled job, or undefined. */
    get(id) {
        return this.jobs.get(id)?.record;
    }
    /** How many jobs are scheduled. */
    get size() {
        return this.jobs.size;
    }
    list() {
        return Array.from(this.jobs.values(), (j) => j.record);
    }
    /** Stop every timer. Stored records are kept, so restore() can bring them back after a restart. */
    stopAll() {
        for (const id of Array.from(this.jobs.keys()))
            this.clearTimer(id);
    }
    /** Set a timer for job.record.runAt, chaining timers when it is further away than setTimeout allows. */
    arm(job, fire) {
        const wait = Math.max(0, job.record.runAt - this.now());
        const step = Math.min(wait, exports.MAX_TIMER_DELAY_MS);
        const timer = this.timers.setTimeout(() => {
            if (this.jobs.get(job.record.id) !== job)
                return;
            if (job.record.runAt - this.now() > 0 && wait > exports.MAX_TIMER_DELAY_MS)
                this.arm(job, fire);
            else
                fire();
        }, step);
        timer?.unref?.();
        job.timer = timer;
    }
    clearTimer(id) {
        const active = this.jobs.get(id);
        if (!active)
            return false;
        if (active.timer !== null)
            this.timers.clearTimeout(active.timer);
        this.jobs.delete(id);
        return true;
    }
}
exports.Scheduler = Scheduler;
function createScheduler(options) {
    return new Scheduler(options);
}
