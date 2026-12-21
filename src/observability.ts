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
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { FrameworkHealth } from "./runtime/health";
import type { FrameworkMetrics } from "./runtime/metrics";

/** The two framework methods these helpers read. */
export interface ObservabilitySource {
  health(): FrameworkHealth;
  metrics(): FrameworkMetrics;
}

export interface PrometheusOptions {
  /** Metric name prefix; default "mythical". */
  readonly prefix?: string;
}

const PREFIX = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/;

function escapeLabel(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"');
}

function metricName(prefix: string, name: string): string {
  return `${prefix}_${name}`;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Render framework.metrics() as Prometheus text exposition format 0.0.4:
 * counters for runs and errors plus average and max handler duration gauges.
 */
export function metricsToPrometheus(metrics: FrameworkMetrics, options: PrometheusOptions = {}): string {
  const prefix = options.prefix ?? "mythical";
  if (typeof prefix !== "string" || !PREFIX.test(prefix)) {
    throw new TypeError(`Prometheus prefix must match ${String(PREFIX)} (letters, digits, _ or :, not starting with a digit)`);
  }
  const lines: string[] = [];
  const header = (name: string, help: string, type: "counter" | "gauge"): string => {
    const full = metricName(prefix, name);
    return `# HELP ${full} ${help}\n# TYPE ${full} ${type}\n`;
  };
  lines.push(
    header("runs_total", "Total handler runs recorded.", "counter"),
    `${metricName(prefix, "runs_total")} ${metrics.totalRuns}\n`,
    header("errors_total", "Total handler errors recorded.", "counter"),
    `${metricName(prefix, "errors_total")} ${metrics.totalErrors}\n`,
  );

  const handlers = [...metrics.handlers].sort((a, b) => compareText(a.kind, b.kind) || compareText(a.plugin, b.plugin) || compareText(a.path, b.path));
  const labels = (plugin: string, kind: string, path: string): string =>
    `{kind="${escapeLabel(kind)}",plugin="${escapeLabel(plugin)}",path="${escapeLabel(path)}"}`;
  const families: Array<{ name: string; help: string; type: "counter" | "gauge"; value: (h: FrameworkMetrics["handlers"][number]) => number }> = [
    { name: "handler_runs_total", help: "Handler runs by plugin, kind and path.", type: "counter", value: (h) => h.runs },
    { name: "handler_errors_total", help: "Handler errors by plugin, kind and path.", type: "counter", value: (h) => h.errors },
    { name: "handler_duration_ms_avg", help: "Average handler duration in milliseconds.", type: "gauge", value: (h) => h.avgMs },
    { name: "handler_duration_ms_max", help: "Maximum handler duration in milliseconds.", type: "gauge", value: (h) => h.maxMs },
  ];
  for (const family of families) {
    const full = metricName(prefix, family.name);
    lines.push(header(family.name, family.help, family.type));
    for (const h of handlers) {
      lines.push(`${full}${labels(h.plugin, h.kind, h.path)} ${family.value(h)}\n`);
    }
  }
  return lines.join("");
}

export interface ObservabilityHandlerOptions {
  /** Any object with health() and metrics(), usually a Framework. */
  readonly framework: ObservabilitySource;
  /** Path for the health JSON; default "/health". */
  readonly healthPath?: string;
  /** Path for metrics; default "/metrics". */
  readonly metricsPath?: string;
}

export type ObservabilityHandler = (req: IncomingMessage, res: ServerResponse) => void;

function checkPath(name: string, value: string): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.includes("?") || value.includes("#")) {
    throw new TypeError(`${name} must be a path that starts with "/" (for example "/health")`);
  }
  return value;
}

function send(res: ServerResponse, status: number, contentType: string, body: string, extraHeaders: Record<string, string> = {}): void {
  res.writeHead(status, { "content-type": contentType, "cache-control": "no-store", ...extraHeaders });
  res.end(body);
}

/**
 * A Node http request listener for GET health and metrics. Unknown paths get
 * 404 and other methods get 405. The health endpoint answers 503 when
 * health().ok is false, so it works as a readiness probe.
 */
export function createObservabilityHandler(options: ObservabilityHandlerOptions): ObservabilityHandler {
  const framework = options.framework;
  if (!framework || typeof framework.health !== "function" || typeof framework.metrics !== "function") {
    throw new TypeError("framework must have health() and metrics() methods");
  }
  const healthPath = checkPath("healthPath", options.healthPath ?? "/health");
  const metricsPath = checkPath("metricsPath", options.metricsPath ?? "/metrics");
  if (healthPath === metricsPath) throw new TypeError("healthPath and metricsPath must be different paths");

  return (req, res) => {
    if (req.method !== "GET") {
      send(res, 405, "application/json; charset=utf-8", `${JSON.stringify({ error: "Method not allowed" })}\n`, { allow: "GET" });
      return;
    }
    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://localhost");
    } catch (error) {
      send(res, 400, "application/json; charset=utf-8", `${JSON.stringify({ error: `Bad request: ${error instanceof Error ? error.message : String(error)}` })}\n`);
      return;
    }
    try {
      if (url.pathname === healthPath) {
        const health = framework.health();
        send(res, health.ok ? 200 : 503, "application/json; charset=utf-8", `${JSON.stringify(health)}\n`);
        return;
      }
      if (url.pathname === metricsPath) {
        const accept = String(req.headers.accept ?? "").toLowerCase();
        const wantsJson = accept.includes("application/json") || url.searchParams.get("format") === "json";
        if (wantsJson) {
          send(res, 200, "application/json; charset=utf-8", `${JSON.stringify(framework.metrics())}\n`);
        } else {
          send(res, 200, "text/plain; version=0.0.4; charset=utf-8", metricsToPrometheus(framework.metrics()));
        }
        return;
      }
      send(res, 404, "application/json; charset=utf-8", `${JSON.stringify({ error: "Not found" })}\n`);
    } catch (error) {
      send(res, 500, "application/json; charset=utf-8", `${JSON.stringify({ error: error instanceof Error ? error.message : String(error) })}\n`);
    }
  };
}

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
export async function createObservabilityServer(options: ObservabilityServerOptions): Promise<ObservabilityServer> {
  const handler = createObservabilityHandler(options);
  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? 0;
  if (typeof host !== "string" || !host.trim()) throw new TypeError("host must be a non-empty interface name or address");
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new TypeError("port must be a whole number from 0 to 65535");
  const server = createServer(handler);
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => reject(error);
    server.once("error", onError);
    server.listen(port, host, () => {
      server.off("error", onError);
      resolve();
    });
  });
  const address = server.address();
  const actualPort = address && typeof address === "object" ? address.port : port;
  const hostPart = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return {
    server,
    host,
    port: actualPort,
    url: `http://${hostPart}:${actualPort}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
