/**
 * Lightweight in-process telemetry for commands, context menus and components:
 * invocation counts, error counts, and average / max duration in milliseconds.
 */
import type { MiddlewareKind } from "./options.mjs";
export type HandlerKind = MiddlewareKind | "autocomplete";
/** Default Prometheus histogram bucket upper bounds, in seconds. */
export declare const DEFAULT_DURATION_BUCKETS_S: readonly number[];
export interface HandlerMetrics {
    readonly kind: HandlerKind;
    readonly plugin: string;
    readonly path: string;
    readonly runs: number;
    readonly errors: number;
    readonly totalMs: number;
    readonly avgMs: number;
    readonly maxMs: number;
    /** Cumulative observation counts per bucket upper bound (in seconds, plus "+Inf"). */
    readonly buckets?: Readonly<Record<string, number>>;
}
export interface FrameworkMetrics {
    readonly totalRuns: number;
    readonly totalErrors: number;
    readonly handlers: readonly HandlerMetrics[];
}
export declare class MetricsTracker {
    private readonly entries;
    record(kind: HandlerKind, plugin: string, path: string, durationMs: number, failed: boolean): void;
    /** Remove all recorded metrics for an unloaded plugin. */
    removePlugin(plugin: string): void;
    snapshot(): FrameworkMetrics;
    reset(): void;
}
/** Human-readable metrics summary for an owner-only /status command or log line. */
export declare function formatMetrics(metrics: FrameworkMetrics): string;
