"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MetricsTracker = exports.DEFAULT_DURATION_BUCKETS_S = void 0;
exports.formatMetrics = formatMetrics;
/** Default Prometheus histogram bucket upper bounds, in seconds. */
exports.DEFAULT_DURATION_BUCKETS_S = Object.freeze([0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]);
class MetricsTracker {
    entries = new Map();
    record(kind, plugin, path, durationMs, failed) {
        const key = `${kind}:${plugin}:${path}`;
        let entry = this.entries.get(key);
        if (!entry) {
            entry = { kind, plugin, path, runs: 0, errors: 0, totalMs: 0, maxMs: 0, buckets: exports.DEFAULT_DURATION_BUCKETS_S.map(() => 0) };
            this.entries.set(key, entry);
        }
        const ms = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
        const sec = ms / 1000;
        entry.runs += 1;
        if (failed)
            entry.errors += 1;
        entry.totalMs += ms;
        if (ms > entry.maxMs)
            entry.maxMs = ms;
        for (let i = 0; i < exports.DEFAULT_DURATION_BUCKETS_S.length; i++) {
            if (sec <= exports.DEFAULT_DURATION_BUCKETS_S[i])
                entry.buckets[i] = (entry.buckets[i] ?? 0) + 1;
        }
    }
    /** Remove all recorded metrics for an unloaded plugin. */
    removePlugin(plugin) {
        for (const [key, entry] of this.entries) {
            if (entry.plugin === plugin)
                this.entries.delete(key);
        }
    }
    snapshot() {
        let totalRuns = 0;
        let totalErrors = 0;
        const handlers = [];
        for (const e of this.entries.values()) {
            totalRuns += e.runs;
            totalErrors += e.errors;
            const buckets = {};
            for (let i = 0; i < exports.DEFAULT_DURATION_BUCKETS_S.length; i++) {
                buckets[String(exports.DEFAULT_DURATION_BUCKETS_S[i])] = e.buckets[i] ?? 0;
            }
            buckets["+Inf"] = e.runs;
            handlers.push({
                kind: e.kind,
                plugin: e.plugin,
                path: e.path,
                runs: e.runs,
                errors: e.errors,
                totalMs: Number(e.totalMs.toFixed(2)),
                avgMs: e.runs ? Number((e.totalMs / e.runs).toFixed(2)) : 0,
                maxMs: Number(e.maxMs.toFixed(2)),
                buckets,
            });
        }
        handlers.sort((a, b) => b.runs - a.runs || a.path.localeCompare(b.path));
        return { totalRuns, totalErrors, handlers };
    }
    reset() {
        this.entries.clear();
    }
}
exports.MetricsTracker = MetricsTracker;
/** Human-readable metrics summary for an owner-only /status command or log line. */
function formatMetrics(metrics) {
    const head = `Metrics: ${metrics.totalRuns} run${metrics.totalRuns === 1 ? "" : "s"}, ${metrics.totalErrors} error${metrics.totalErrors === 1 ? "" : "s"}`;
    if (!metrics.handlers.length)
        return `${head} (no handlers recorded yet)`;
    const lines = metrics.handlers.map((h) => `  - [${h.kind}] ${h.plugin}/${h.path}: ${h.runs} runs, ${h.errors} err, avg ${h.avgMs}ms, max ${h.maxMs}ms`);
    return [head, ...lines].join("\n");
}
