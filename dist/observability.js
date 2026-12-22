"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.healthToPrometheus = healthToPrometheus;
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
const metrics_1 = require("./runtime/metrics");
const PREFIX = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/;
function checkPrefix(raw) {
    const prefix = raw ?? "djs_plugin";
    if (typeof prefix !== "string" || !PREFIX.test(prefix)) {
        throw new TypeError(`Prometheus prefix must match ${String(PREFIX)} (letters, digits, _ or :, not starting with a digit)`);
    }
    return prefix;
}
function escapeLabel(value) {
    return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"');
}
function metricName(prefix, name) {
    return `${prefix}_${name}`;
}
function compareText(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
}
function header(prefix, name, help, type) {
    const full = metricName(prefix, name);
    return `# HELP ${full} ${help}\n# TYPE ${full} ${type}\n`;
}
/**
 * Render framework.health() as Prometheus gauges and counters:
 * overall `up`, per-plugin `plugin_up`, `plugin_running_handlers`, and `plugin_errors_total`.
 */
function healthToPrometheus(health, options = {}) {
    const prefix = checkPrefix(options.prefix);
    const plugins = [...health.plugins].sort((a, b) => compareText(a.name, b.name));
    const lines = [
        header(prefix, "up", "1 when the framework health check is ok, 0 otherwise.", "gauge"),
        `${metricName(prefix, "up")} ${health.ok ? 1 : 0}\n`,
        header(prefix, "plugin_up", "1 when the plugin is loaded and enabled, 0 otherwise.", "gauge"),
    ];
    for (const p of plugins) {
        const up = p.status === "loaded" && p.enabled ? 1 : 0;
        lines.push(`${metricName(prefix, "plugin_up")}{plugin="${escapeLabel(p.name)}"} ${up}\n`);
    }
    lines.push(header(prefix, "plugin_running_handlers", "Currently executing handlers for each plugin.", "gauge"));
    for (const p of plugins) {
        lines.push(`${metricName(prefix, "plugin_running_handlers")}{plugin="${escapeLabel(p.name)}"} ${p.running}\n`);
    }
    lines.push(header(prefix, "plugin_errors_total", "Total errors recorded for each plugin.", "counter"));
    for (const p of plugins) {
        lines.push(`${metricName(prefix, "plugin_errors_total")}{plugin="${escapeLabel(p.name)}"} ${p.errors}\n`);
    }
    return lines.join("");
}
/**
 * Render framework.metrics() as Prometheus text exposition format 0.0.4:
 * counters for runs and errors, plus a seconds-based duration histogram per handler.
 * Pass `options.health` to append framework and per-plugin health metrics.
 */
function metricsToPrometheus(metrics, options = {}) {
    const prefix = checkPrefix(options.prefix);
    const lines = [
        header(prefix, "runs_total", "Total handler runs recorded.", "counter"),
        `${metricName(prefix, "runs_total")} ${metrics.totalRuns}\n`,
        header(prefix, "errors_total", "Total handler errors recorded.", "counter"),
        `${metricName(prefix, "errors_total")} ${metrics.totalErrors}\n`,
    ];
    const handlers = [...metrics.handlers].sort((a, b) => compareText(a.kind, b.kind) || compareText(a.plugin, b.plugin) || compareText(a.path, b.path));
    const baseLabels = (plugin, kind, path) => `kind="${escapeLabel(kind)}",plugin="${escapeLabel(plugin)}",path="${escapeLabel(path)}"`;
    const runsName = metricName(prefix, "handler_runs_total");
    lines.push(header(prefix, "handler_runs_total", "Handler runs by plugin, kind and path.", "counter"));
    for (const h of handlers) {
        lines.push(`${runsName}{${baseLabels(h.plugin, h.kind, h.path)}} ${h.runs}\n`);
    }
    const errName = metricName(prefix, "handler_errors_total");
    lines.push(header(prefix, "handler_errors_total", "Handler errors by plugin, kind and path.", "counter"));
    for (const h of handlers) {
        lines.push(`${errName}{${baseLabels(h.plugin, h.kind, h.path)}} ${h.errors}\n`);
    }
    const durName = metricName(prefix, "handler_duration_seconds");
    lines.push(header(prefix, "handler_duration_seconds", "Handler duration in seconds.", "histogram"));
    for (const h of handlers) {
        const lbl = baseLabels(h.plugin, h.kind, h.path);
        const buckets = h.buckets;
        for (const bound of metrics_1.DEFAULT_DURATION_BUCKETS_S) {
            const key = String(bound);
            const count = buckets && key in buckets ? buckets[key] : h.maxMs / 1000 <= bound ? h.runs : 0;
            lines.push(`${durName}_bucket{${lbl},le="${key}"} ${count}\n`);
        }
        lines.push(`${durName}_bucket{${lbl},le="+Inf"} ${h.runs}\n`);
        lines.push(`${durName}_sum{${lbl}} ${Number((h.totalMs / 1000).toFixed(6))}\n`);
        lines.push(`${durName}_count{${lbl}} ${h.runs}\n`);
    }
    if (options.health) {
        lines.push(healthToPrometheus(options.health, { prefix }));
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
                    send(res, 200, "text/plain; version=0.0.4; charset=utf-8", metricsToPrometheus(framework.metrics(), { health: framework.health() }));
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
