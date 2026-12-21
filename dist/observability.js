"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.metricsToPrometheus = metricsToPrometheus;
exports.createObservabilityHandler = createObservabilityHandler;
exports.createObservabilityServer = createObservabilityServer;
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
const node_http_1 = require("node:http");
const PREFIX = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/;
function escapeLabel(value) {
    return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"');
}
function metricName(prefix, name) {
    return `${prefix}_${name}`;
}
function compareText(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
}
/**
 * Render framework.metrics() as Prometheus text exposition format 0.0.4:
 * counters for runs and errors plus average and max handler duration gauges.
 */
function metricsToPrometheus(metrics, options = {}) {
    const prefix = options.prefix ?? "mythical";
    if (typeof prefix !== "string" || !PREFIX.test(prefix)) {
        throw new TypeError(`Prometheus prefix must match ${String(PREFIX)} (letters, digits, _ or :, not starting with a digit)`);
    }
    const lines = [];
    const header = (name, help, type) => {
        const full = metricName(prefix, name);
        return `# HELP ${full} ${help}\n# TYPE ${full} ${type}\n`;
    };
    lines.push(header("runs_total", "Total handler runs recorded.", "counter"), `${metricName(prefix, "runs_total")} ${metrics.totalRuns}\n`, header("errors_total", "Total handler errors recorded.", "counter"), `${metricName(prefix, "errors_total")} ${metrics.totalErrors}\n`);
    const handlers = [...metrics.handlers].sort((a, b) => compareText(a.kind, b.kind) || compareText(a.plugin, b.plugin) || compareText(a.path, b.path));
    const labels = (plugin, kind, path) => `{kind="${escapeLabel(kind)}",plugin="${escapeLabel(plugin)}",path="${escapeLabel(path)}"}`;
    const families = [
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
function checkPath(name, value) {
    if (typeof value !== "string" || !value.startsWith("/") || value.includes("?") || value.includes("#")) {
        throw new TypeError(`${name} must be a path that starts with "/" (for example "/health")`);
    }
    return value;
}
function send(res, status, contentType, body, extraHeaders = {}) {
    res.writeHead(status, { "content-type": contentType, "cache-control": "no-store", ...extraHeaders });
    res.end(body);
}
/**
 * A Node http request listener for GET health and metrics. Unknown paths get
 * 404 and other methods get 405. The health endpoint answers 503 when
 * health().ok is false, so it works as a readiness probe.
 */
function createObservabilityHandler(options) {
    const framework = options.framework;
    if (!framework || typeof framework.health !== "function" || typeof framework.metrics !== "function") {
        throw new TypeError("framework must have health() and metrics() methods");
    }
    const healthPath = checkPath("healthPath", options.healthPath ?? "/health");
    const metricsPath = checkPath("metricsPath", options.metricsPath ?? "/metrics");
    if (healthPath === metricsPath)
        throw new TypeError("healthPath and metricsPath must be different paths");
    return (req, res) => {
        if (req.method !== "GET") {
            send(res, 405, "application/json; charset=utf-8", `${JSON.stringify({ error: "Method not allowed" })}\n`, { allow: "GET" });
            return;
        }
        let url;
        try {
            url = new URL(req.url ?? "/", "http://localhost");
        }
        catch (error) {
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
                }
                else {
                    send(res, 200, "text/plain; version=0.0.4; charset=utf-8", metricsToPrometheus(framework.metrics()));
                }
                return;
            }
            send(res, 404, "application/json; charset=utf-8", `${JSON.stringify({ error: "Not found" })}\n`);
        }
        catch (error) {
            send(res, 500, "application/json; charset=utf-8", `${JSON.stringify({ error: error instanceof Error ? error.message : String(error) })}\n`);
        }
    };
}
/** Start an http server with the observability handler. Stop it with close(). */
async function createObservabilityServer(options) {
    const handler = createObservabilityHandler(options);
    const host = options.host ?? "127.0.0.1";
    const port = options.port ?? 0;
    if (typeof host !== "string" || !host.trim())
        throw new TypeError("host must be a non-empty interface name or address");
    if (!Number.isInteger(port) || port < 0 || port > 65535)
        throw new TypeError("port must be a whole number from 0 to 65535");
    const server = (0, node_http_1.createServer)(handler);
    await new Promise((resolve, reject) => {
        const onError = (error) => reject(error);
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
        close: () => new Promise((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
        }),
    };
}
