/**
 * Lightweight in-process telemetry for commands, context menus and components:
 * invocation counts, error counts, and average / max duration in milliseconds.
 */
import type { MiddlewareKind } from "./options";

export type HandlerKind = MiddlewareKind | "autocomplete";

export interface HandlerMetrics {
  readonly kind: HandlerKind;
  readonly plugin: string;
  readonly path: string;
  readonly runs: number;
  readonly errors: number;
  readonly totalMs: number;
  readonly avgMs: number;
  readonly maxMs: number;
}

export interface FrameworkMetrics {
  readonly totalRuns: number;
  readonly totalErrors: number;
  readonly handlers: readonly HandlerMetrics[];
}

interface MutableEntry {
  readonly kind: HandlerKind;
  readonly plugin: string;
  readonly path: string;
  runs: number;
  errors: number;
  totalMs: number;
  maxMs: number;
}

export class MetricsTracker {
  private readonly entries = new Map<string, MutableEntry>();

  record(kind: HandlerKind, plugin: string, path: string, durationMs: number, failed: boolean): void {
    const key = `${kind}:${plugin}:${path}`;
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { kind, plugin, path, runs: 0, errors: 0, totalMs: 0, maxMs: 0 };
      this.entries.set(key, entry);
    }
    const ms = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
    entry.runs += 1;
    if (failed) entry.errors += 1;
    entry.totalMs += ms;
    if (ms > entry.maxMs) entry.maxMs = ms;
  }

  snapshot(): FrameworkMetrics {
    let totalRuns = 0;
    let totalErrors = 0;
    const handlers: HandlerMetrics[] = [];
    for (const e of this.entries.values()) {
      totalRuns += e.runs;
      totalErrors += e.errors;
      handlers.push({
        kind: e.kind,
        plugin: e.plugin,
        path: e.path,
        runs: e.runs,
        errors: e.errors,
        totalMs: Number(e.totalMs.toFixed(2)),
        avgMs: e.runs ? Number((e.totalMs / e.runs).toFixed(2)) : 0,
        maxMs: Number(e.maxMs.toFixed(2)),
      });
    }
    handlers.sort((a, b) => b.runs - a.runs || a.path.localeCompare(b.path));
    return { totalRuns, totalErrors, handlers };
  }

  reset(): void {
    this.entries.clear();
  }
}

/** Human-readable metrics summary for an owner-only /status command or log line. */
export function formatMetrics(metrics: FrameworkMetrics): string {
  const head = `Metrics: ${metrics.totalRuns} run${metrics.totalRuns === 1 ? "" : "s"}, ${metrics.totalErrors} error${metrics.totalErrors === 1 ? "" : "s"}`;
  if (!metrics.handlers.length) return `${head} (no handlers recorded yet)`;
  const lines = metrics.handlers.map(
    (h) => `  - [${h.kind}] ${h.plugin}/${h.path}: ${h.runs} runs, ${h.errors} err, avg ${h.avgMs}ms, max ${h.maxMs}ms`,
  );
  return [head, ...lines].join("\n");
}
