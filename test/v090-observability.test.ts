import { test } from "node:test";
import assert from "node:assert/strict";
import { definePlugin } from "../src";
import { createObservabilityServer, healthToPrometheus, metricsToPrometheus } from "../src/observability";
import { createTestHarness } from "../src/testing";

test("metricsToPrometheus emits handler_duration_seconds histogram and omits legacy avgMs/maxMs gauges", async () => {
  const plugin = definePlugin({
    name: "greet",
    commands: [
      {
        name: "hello",
        description: "Say hello",
        async run(ctx) {
          await ctx.replyPrivately("hi");
        },
      },
    ],
  });
  const h = await createTestHarness({ plugins: [plugin] });
  await h.command("hello");

  const text = metricsToPrometheus(h.framework.metrics());
  assert.match(text, /# TYPE djs_plugin_handler_duration_seconds histogram/);
  assert.match(text, /djs_plugin_handler_duration_seconds_bucket\{kind="command",plugin="greet",path="hello",le="0\.005"\}/);
  assert.match(text, /djs_plugin_handler_duration_seconds_bucket\{kind="command",plugin="greet",path="hello",le="\+Inf"\} 1\n/);
  assert.match(text, /djs_plugin_handler_duration_seconds_sum\{kind="command",plugin="greet",path="hello"\} /);
  assert.match(text, /djs_plugin_handler_duration_seconds_count\{kind="command",plugin="greet",path="hello"\} 1\n/);
  assert.doesNotMatch(text, /handler_duration_ms_avg/);
  assert.doesNotMatch(text, /handler_duration_ms_max/);
  await h.dispose();
});

test("healthToPrometheus emits framework and per-plugin health gauges and GET /metrics includes them automatically", async () => {
  const plugin = definePlugin({
    name: "ping",
    commands: [{ name: "ping", description: "Ping", async run(ctx) { await ctx.replyPrivately("pong"); } }],
  });
  const h = await createTestHarness({ plugins: [plugin] });
  await h.command("ping");

  const healthText = healthToPrometheus(h.framework.health());
  assert.match(healthText, /# TYPE djs_plugin_up gauge\ndjs_plugin_up 1\n/);
  assert.match(healthText, /djs_plugin_plugin_up\{plugin="ping"\} 1\n/);
  assert.match(healthText, /djs_plugin_plugin_running_handlers\{plugin="ping"\} 0\n/);
  assert.match(healthText, /djs_plugin_plugin_errors_total\{plugin="ping"\} 0\n/);

  const combined = metricsToPrometheus(h.framework.metrics(), { health: h.framework.health() });
  assert.match(combined, /djs_plugin_up 1\n/);
  assert.match(combined, /djs_plugin_handler_duration_seconds_count/);

  const obs = await createObservabilityServer({ framework: h.framework });
  try {
    const res = await fetch(`${obs.url}/metrics`);
    const body = await res.text();
    assert.match(body, /djs_plugin_up 1\n/);
    assert.match(body, /djs_plugin_plugin_up\{plugin="ping"\} 1\n/);
  } finally {
    await obs.close();
    await h.dispose();
  }
});

test("framework.unloadPlugin() removes that plugin's entries from framework.metrics()", async () => {
  const a = definePlugin({
    name: "alpha",
    commands: [{ name: "a", description: "A", async run(ctx) { await ctx.replyPrivately("a"); } }],
  });
  const b = definePlugin({
    name: "beta",
    commands: [{ name: "b", description: "B", async run(ctx) { await ctx.replyPrivately("b"); } }],
  });
  const h = await createTestHarness({ plugins: [a, b] });
  await h.command("a");
  await h.command("b");
  assert.equal(h.framework.metrics().handlers.length, 2);

  await h.framework.unloadPlugin("alpha");
  const after = h.framework.metrics();
  assert.equal(after.handlers.length, 1);
  assert.equal(after.handlers[0]?.plugin, "beta");
  await h.dispose();
});
