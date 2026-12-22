/**
 * Observability helpers for hosts that run an HTTP status page or scrape
 * metrics outside the Discord client. Zero dependencies: only node:http.
 *
 * ```ts
 * import { createObservabilityServer } from "<package>/observability";
 * const obs = await createObservabilityServer({ framework, host: "127.0.0.1", port: 3000 });
 * // GET /health  -> JSON, 200 when health().ok, 503 otherwise
 * // GET /metrics -> Prometheus text (or JSON with Accept: application/json)
 * await obs.close();
 * ```
 *
 * These helpers never start themselves and add no auth. Bind to localhost and
 * put a reverse proxy in front when the endpoints must be reachable.
 */
import { type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { FrameworkHealth } from "./runtime/health.mjs";
import { type FrameworkMetrics } from "./runtime/metrics.mjs";
/** The two framework methods these helpers read. */
export interface ObservabilitySource {
    health(): FrameworkHealth;
    metrics(): FrameworkMetrics;
}
export interface PrometheusOptions {
    /** Metric name prefix; default "djs_plugin". */
    readonly prefix?: string;
    /** Optional framework health snapshot to append as Prometheus gauges/counters. */
    readonly health?: FrameworkHealth;
}
/**
 * Render framework.health() as Prometheus gauges and counters:
 * overall `up`, per-plugin `plugin_up`, `plugin_running_handlers`, and `plugin_errors_total`.
 */
export declare function healthToPrometheus(health: FrameworkHealth, options?: Pick<PrometheusOptions, "prefix">): string;
/**
 * Render framework.metrics() as Prometheus text exposition format 0.0.4:
 * counters for runs and errors, plus a seconds-based duration histogram per handler.
 * Pass `options.health` to append framework and per-plugin health metrics.
 */
export declare function metricsToPrometheus(metrics: FrameworkMetrics, options?: PrometheusOptions): string;
export interface ObservabilityHandlerOptions {
    /** Any object with health() and metrics(), usually a Framework. */
    readonly framework: ObservabilitySource;
    /** Path for the health JSON; default "/health". */
    readonly healthPath?: string;
    /** Path for metrics; default "/metrics". */
    readonly metricsPath?: string;
}
export type ObservabilityHandler = (req: IncomingMessage, res: ServerResponse) => void;
/**
 * A Node http request listener for GET health and metrics. Unknown paths get
 * 404 and other methods get 405. The health endpoint answers 503 when
 * health().ok is false, so it works as a readiness probe.
 */
export declare function createObservabilityHandler(options: ObservabilityHandlerOptions): ObservabilityHandler;
export interface ObservabilityServerOptions extends ObservabilityHandlerOptions {
    /** Interface to bind; default "127.0.0.1" (localhost only). */
    readonly host?: string;
    /** Port to bind; default 0 (a free port chosen by the system). */
    readonly port?: number;
}
export interface ObservabilityServer {
    readonly server: Server;
    readonly host: string;
    readonly port: number;
    readonly url: string;
    /** Stop listening and wait until open connections close. */
    close(): Promise<void>;
}
/** Start an http server with the observability handler. Stop it with close(). */
export declare function createObservabilityServer(options: ObservabilityServerOptions): Promise<ObservabilityServer>;
