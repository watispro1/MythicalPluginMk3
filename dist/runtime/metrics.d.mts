/**
 * Lightweight in-process telemetry for commands, context menus and components:
 * invocation counts, error counts, and average / max duration in milliseconds.
 */
import type { MiddlewareKind } from "./options.mjs";
export interface HandlerMetrics {
    readonly kind: MiddlewareKind;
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
export declare class MetricsTracker {
    private readonly entries;
    record(kind: MiddlewareKind, plugin: string, path: string, durationMs: number, failed: boolean): void;
    snapshot(): FrameworkMetrics;
    reset(): void;
}
/** Human-readable metrics summary for an owner-only /status command or log line. */
export declare function formatMetrics(metrics: FrameworkMetrics): string;
