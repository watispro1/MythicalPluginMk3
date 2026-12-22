/** The ./observability subpath: Prometheus text and HTTP health/metrics helpers. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFramework, definePlugin, MemoryConfigStore } from "../src";
import { createObservabilityHandler, createObservabilityServer, metricsToPrometheus } from "../src/observability";
import { createTestHarness } from "../src/testing";

test("metricsToPrometheus renders counters, gauges and escaped labels", () => {
  const text = metricsToPrometheus({
    totalRuns: 3,
    totalErrors: 1,
    handlers: [
      { kind: "component", plugin: "shop", path: "buy/more", runs: 1, errors: 0, totalMs: 4, avgMs: 4, maxMs: 4 },
      { kind: "command", plugin: 'a"b', path: "x\\y\nz", runs: 2, errors: 1, totalMs: 3, avgMs: 1.5, maxMs: 2 },
    ],
  });
  assert.match(text, /# TYPE djs_plugin_runs_total counter\ndjs_plugin_runs_total 3\n/);
  assert.match(text, /djs_plugin_errors_total 1\n/);
  assert.match(text, /djs_plugin_handler_runs_total\{kind="command",plugin="a\\"b",path="x\\\\y\\nz"\} 2\n/);
  assert.match(text, /djs_plugin_handler_errors_total\{kind="command",plugin="a\\"b",path="x\\\\y\\nz"\} 1\n/);
  assert.match(text, /djs_plugin_handler_duration_seconds_sum\{kind="component",plugin="shop",path="buy\/more"\} 0\.004\n/);
  assert.match(text, /djs_plugin_handler_duration_seconds_count\{kind="command",plugin="a\\"b",path="x\\\\y\\nz"\} 2\n/);
  // Handlers are sorted by kind, plugin, path so the output is stable.
  assert.ok(text.indexOf('kind="command"') < text.indexOf('kind="component"'));
  // A custom prefix works; a bad one throws.
  assert.match(metricsToPrometheus({ totalRuns: 0, totalErrors: 0, handlers: [] }, { prefix: "bot_1" }), /^# HELP bot_1_runs_total/m);
  assert.ok(metricsToPrometheus({ totalRuns: 0, totalErrors: 0, handlers: [] }).endsWith("\n"));
  assert.throws(() => metricsToPrometheus({ totalRuns: 0, totalErrors: 0, handlers: [] }, { prefix: "1bad" }), /prefix/);
  assert.throws(() => metricsToPrometheus({ totalRuns: 0, totalErrors: 0, handlers: [] }, { prefix: "a-b" }), /prefix/);
});

test("the HTTP handler serves health, metrics, 404 and 405", async () => {
  const plugin = definePlugin({
    name: "greet",
    commands: [
      {
        name: "hello",
        description: "Say hello",
        async run(ctx) {
          await ctx.interaction.reply("hi");
        },
      },
    ],
  });
  const h = await createTestHarness({ plugins: [plugin] });
  let obs: Awaited<ReturnType<typeof createObservabilityServer>> | null = null;
  try {
    await h.command("hello");
    obs = await createObservabilityServer({ framework: h.framework });
    assert.equal(obs.host, "127.0.0.1");
    assert.ok(obs.port > 0);
    assert.equal(obs.url, `http://127.0.0.1:${obs.port}`);

    const health = await fetch(`${obs.url}/health`);
    assert.equal(health.status, 200);
    const healthBody = (await health.json()) as { ok: boolean; plugins: { name: string }[] };
    assert.equal(healthBody.ok, true);
    assert.equal(healthBody.plugins[0]?.name, "greet");

    const metrics = await fetch(`${obs.url}/metrics`);
    assert.equal(metrics.status, 200);
    assert.match(metrics.headers.get("content-type") ?? "", /text\/plain/);
    const text = await metrics.text();
    assert.match(text, /djs_plugin_handler_runs_total\{kind="command",plugin="greet",path="hello"\} 1/);

    const asJson = await fetch(`${obs.url}/metrics`, { headers: { accept: "application/json" } });
    assert.equal(asJson.status, 200);
    assert.match(asJson.headers.get("content-type") ?? "", /application\/json/);
    assert.equal(((await asJson.json()) as { totalRuns: number }).totalRuns, 1);
    const viaQuery = await fetch(`${obs.url}/metrics?format=json`);
    assert.equal(((await viaQuery.json()) as { totalRuns: number }).totalRuns, 1);

    const missing = await fetch(`${obs.url}/nope`);
    assert.equal(missing.status, 404);
    const post = await fetch(`${obs.url}/health`, { method: "POST" });
    assert.equal(post.status, 405);
    assert.equal(post.headers.get("allow"), "GET");

    await obs.close();
    const closed = obs;
    obs = null;
    await assert.rejects(() => fetch(`${closed.url}/health`));
  } finally {
    if (obs) await obs.close();
    await h.dispose();
  }
});

test("health answers 503 when a plugin failed and paths/options are validated", async () => {
  const broken = definePlugin({
    name: "broken",
    onLoad() {
      throw new Error("boom");
    },
  });
  const fw = createFramework({ branding: { name: "Bot" }, store: new MemoryConfigStore(), plugins: [broken] });
  await fw.load().catch(() => undefined);
  assert.equal(fw.health().ok, false);
  const obs = await createObservabilityServer({ framework: fw, healthPath: "/ready", metricsPath: "/prom" });
  try {
    const res = await fetch(`${obs.url}/ready`);
    assert.equal(res.status, 503);
    assert.equal(((await res.json()) as { ok: boolean }).ok, false);
    assert.equal((await fetch(`${obs.url}/health`)).status, 404);
    assert.equal((await fetch(`${obs.url}/prom`)).status, 200);
  } finally {
    await obs.close();
  }

  assert.throws(() => createObservabilityHandler({ framework: {} as never }), /health\(\) and metrics\(\)/);
  assert.throws(() => createObservabilityHandler({ framework: fw, healthPath: "health" }), /starts with/);
  assert.throws(() => createObservabilityHandler({ framework: fw, healthPath: "/x", metricsPath: "/x" }), /different/);
  await assert.rejects(() => createObservabilityServer({ framework: fw, port: 70000 }), /0 to 65535/);
  await assert.rejects(() => createObservabilityServer({ framework: fw, host: " " }), /host/);
});
