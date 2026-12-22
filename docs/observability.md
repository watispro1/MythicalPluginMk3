# Observability export

Back to the [README](../README.md).

The framework keeps health and metrics in memory:

- `framework.health()`: per-plugin status, listeners, running handlers, errors
  and an overall `ok`.
- `framework.metrics()`: per-handler runs, errors, average and max latency.
- `formatHealth()` and `formatMetrics()`: readable text for an owner-only
  `/status` command.

Hosts that run an HTTP server, a container health probe or a Prometheus
scraper can export the same data with the `mythicalpluginmk3/observability`
subpath. It uses only `node:http` and has no runtime dependencies.

## Prometheus text

`metricsToPrometheus(metrics, { prefix })` turns `framework.metrics()` into
Prometheus text exposition format 0.0.4. The prefix defaults to `mythical`.

```ts
import { metricsToPrometheus } from "mythicalpluginmk3/observability";

const text = metricsToPrometheus(framework.metrics());
```

Metric names with the default prefix:

| Metric | Type | Meaning |
| --- | --- | --- |
| `mythical_runs_total` | counter | All handler runs. |
| `mythical_errors_total` | counter | All handler errors. |
| `mythical_handler_runs_total` | counter | Runs by `kind`, `plugin` and `path`. |
| `mythical_handler_errors_total` | counter | Errors by `kind`, `plugin` and `path`. |
| `mythical_handler_duration_ms_avg` | gauge | Average duration in milliseconds. |
| `mythical_handler_duration_ms_max` | gauge | Maximum duration in milliseconds. |

Label values are escaped for quotes, backslashes and newlines. Handlers are
sorted by kind, plugin and path so output does not jump between scrapes. A bad
prefix throws `TypeError`; valid prefixes use letters, digits, `_` or `:` and
start with a letter, `_` or `:`.

## HTTP endpoints

`createObservabilityHandler({ framework, healthPath, metricsPath })` returns a
Node `http` request listener:

- `GET /health` returns `framework.health()` as JSON. Status is `200` when
  `health().ok` is true and `503` when a plugin failed to load, so it works as
  a readiness probe.
- `GET /metrics` returns Prometheus text. With `Accept: application/json` or
  `?format=json` it returns `framework.metrics()` as JSON instead.
- Unknown paths return `404`. Any method other than `GET` returns `405` with
  `Allow: GET`.
- If `health()` or `metrics()` throws, the response is `500` with a JSON error
  instead of crashing the server.

Paths default to `/health` and `/metrics` and must start with `/`. They must
be different.

```ts
import { createServer } from "node:http";
import { createObservabilityHandler } from "mythicalpluginmk3/observability";

const server = createServer(createObservabilityHandler({ framework }));
```

## Starting the server

`createObservabilityServer({ framework, host, port, healthPath, metricsPath })`
creates and starts an HTTP server and returns it:

```ts
import { createObservabilityServer } from "mythicalpluginmk3/observability";

const obs = await createObservabilityServer({ framework, host: "127.0.0.1", port: 3000 });
console.log(`Health: ${obs.url}/health`);
// Later, on shutdown:
await obs.close();
```

- `host` defaults to `127.0.0.1` and `port` defaults to `0` (a free port chosen
  by the system). Use `obs.port` and `obs.url` for the real values.
- `close()` stops listening and waits for open connections to close.
- The framework never starts a server by itself. Call this from your bot's
  start-up code and close it during shutdown, next to `framework.unload()`.

There is no built-in authentication or CORS. Keep the default localhost bind
and put a reverse proxy in front when the endpoints must be reachable from
another machine. Only expose them to a network that should see plugin names
and error messages.

## Testing

The test harness works with the helpers directly. For example, start a server
on port 0, `fetch` it, and call `close()` in a `finally` block. The observability
types are exported for both CommonJS and ES modules, like the rest of the
package.

## Prometheus histograms and health gauges (0.9.0+)

`metricsToPrometheus()` exports handler latencies as seconds-based Prometheus
histograms (`<prefix>_handler_duration_seconds_bucket`, `_sum`, `_count`) so
you can compute percentiles and rolling averages in PromQL with
`histogram_quantile()` and `rate()`.

Use `healthToPrometheus(framework.health())` — or pass `{ health: framework.health() }`
to `metricsToPrometheus()` — to export framework and per-plugin health gauges
(`<prefix>_up`, `<prefix>_plugin_up`, `<prefix>_plugin_running_handlers`,
`<prefix>_plugin_errors_total`). `createObservabilityHandler()` includes health
metrics automatically on `GET /metrics`.
