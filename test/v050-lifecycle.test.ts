/** 0.5.0: lifecycle fixes (idempotent load/unload, failed plugins, listener cleanup, serialization) and hot reload. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { Client } from "discord.js";
import { DefinitionError, FrameworkError, LifecycleError, MemoryConfigStore, createFramework, definePlugin, type Plugin } from "../src";
import { recordingLogger } from "./fakes";

const store = () => new MemoryConfigStore();
const fw = (plugins: Plugin[], extra: Record<string, unknown> = {}) => createFramework({ branding: { name: "T" }, store: store(), plugins, ...extra });
const tick = () => new Promise((r) => setImmediate(r));
const emitter = () => new EventEmitter() as unknown as Client;

test("load() twice runs onLoad once per plugin, and retries only the plugins that failed", async () => {
  const calls: string[] = [];
  let failNext = true;
  const ok = definePlugin({ name: "ok", onLoad: () => void calls.push("ok") });
  const flaky = definePlugin({
    name: "flaky",
    onLoad: () => {
      calls.push("flaky");
      if (failNext) throw new Error("db down");
    },
  });
  const app = fw([ok, flaky]);
  await assert.rejects(app.load(), LifecycleError);
  assert.equal(app.pluginStatus("flaky"), "failed");
  failNext = false;
  await app.load();
  assert.deepEqual(calls, ["ok", "flaky", "flaky"]);
  assert.equal(app.pluginStatus("flaky"), "loaded");
  await app.load();
  assert.equal(calls.length, 3, "nothing loads twice");
});

test("concurrent load() calls run each onLoad once", async () => {
  let n = 0;
  const p = definePlugin({ name: "slow", onLoad: async () => { n++; await tick(); } });
  const app = fw([p]);
  await Promise.all([app.load(), app.load(), app.load()]);
  assert.equal(n, 1);
});

test("unload() twice runs onUnload once, and never for a plugin whose onLoad failed", async () => {
  const unloaded: string[] = [];
  const good = definePlugin({ name: "good", onUnload: () => void unloaded.push("good") });
  const bad = definePlugin({ name: "bad", onLoad: () => { throw new Error("nope"); }, onUnload: () => void unloaded.push("bad") });
  const app = fw([good, bad]);
  await assert.rejects(app.load());
  await app.unload();
  await app.unload();
  assert.deepEqual(unloaded, ["good"]);
  assert.equal(app.pluginStatus("good"), "unloaded");
});

test("a plugin whose onLoad failed gets no events and no onReady, and health() reports it", async () => {
  const seen: string[] = [];
  const broken = definePlugin({
    name: "broken",
    onLoad: () => { throw new Error("missing token"); },
    onReady: () => void seen.push("ready"),
    events: { guildCreate: () => void seen.push("event") },
  });
  const fine = definePlugin({ name: "fine", events: { guildCreate: () => void seen.push("fine") } });
  const app = fw([broken, fine]);
  const client = emitter();
  app.attach(client);
  await assert.rejects(app.load());
  await app.ready(client);
  client.emit("guildCreate", { id: "1" } as never);
  await app.idle();
  assert.deepEqual(seen, ["fine"]);
  const health = app.health();
  assert.equal(health.ok, false);
  assert.match(health.problems.join("\n"), /broken failed to load \(onLoad\): missing token/);
  assert.equal(health.plugins.find((p) => p.name === "broken")?.listeners, 0);
  assert.equal(app.diagnostics().pluginStatus.broken, "failed");
});

test("disablePlugin removes listeners from the client they were added to, even after ready() with another client", async () => {
  const seen: string[] = [];
  const p = definePlugin({ name: "watch", events: { guildCreate: () => void seen.push("x") } });
  const app = fw([p]);
  const first = emitter();
  const second = emitter();
  app.attach(first);
  await app.load();
  await app.ready(second);
  await app.disablePlugin("watch");
  first.emit("guildCreate", {} as never);
  await app.idle();
  assert.deepEqual(seen, [], "the listener came off the first client");
  assert.equal((first as unknown as EventEmitter).listenerCount("guildCreate"), 0);
});

test("ctx.on, ctx.setInterval and ctx.onCleanup are released on unload; ctx.on follows disable and enable", async () => {
  const seen: string[] = [];
  const cleaned: string[] = [];
  let ticks = 0;
  const p = definePlugin({
    name: "scoped",
    onLoad(ctx) {
      ctx.on("messageCreate", (m) => void seen.push((m as unknown as { id: string }).id));
      ctx.setInterval(() => void ticks++, 5);
      ctx.onCleanup(() => void cleaned.push("first"));
      ctx.onCleanup(() => { cleaned.push("second"); throw new Error("cleanup broke"); });
    },
  });
  const { lines, logger } = recordingLogger();
  const app = fw([p], { logger });
  const client = emitter();
  app.attach(client);
  await app.load();
  client.emit("messageCreate", { id: "a" } as never);
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(ticks > 0, "the interval ran");
  await app.disablePlugin("scoped");
  client.emit("messageCreate", { id: "b" } as never);
  await app.enablePlugin("scoped");
  client.emit("messageCreate", { id: "c" } as never);
  await app.idle();
  assert.deepEqual(seen, ["a", "c"]);
  const health = app.health().plugins[0]!;
  assert.equal(health.listeners, 1);
  assert.equal(health.timers, 1);
  await app.unload();
  const after = ticks;
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(ticks, after, "the interval was cleared");
  assert.equal((client as unknown as EventEmitter).listenerCount("messageCreate"), 0);
  assert.deepEqual(cleaned, ["second", "first"], "cleanups run last first, all of them");
  assert.ok(lines.some((l) => l.level === "error" && l.message.includes("Plugin scoped failed handling cleanup")));
});

test("ctx.on before attach() waits for attach; its remover works", async () => {
  const seen: string[] = [];
  let remove: () => void = () => undefined;
  const p = definePlugin({ name: "early", onLoad: (ctx) => { remove = ctx.on("guildCreate", () => void seen.push("x")); } });
  const app = fw([p]);
  await app.load();
  const client = emitter();
  app.attach(client);
  client.emit("guildCreate", {} as never);
  await app.idle();
  remove();
  client.emit("guildCreate", {} as never);
  await app.idle();
  assert.deepEqual(seen, ["x"]);
});

test("unload() waits for running event handlers before onUnload", async () => {
  const order: string[] = [];
  let release: () => void = () => undefined;
  const p = definePlugin({
    name: "busy",
    events: { guildCreate: async () => { order.push("start"); await new Promise<void>((r) => (release = r)); order.push("end"); } },
    onUnload: () => void order.push("unload"),
  });
  const app = fw([p]);
  const client = emitter();
  app.attach(client);
  await app.load();
  client.emit("guildCreate", {} as never);
  await tick();
  const unloading = app.unload();
  await tick();
  assert.deepEqual(order, ["start"]);
  release();
  await unloading;
  assert.deepEqual(order, ["start", "end", "unload"]);
});

test("drainTimeoutMs bounds the wait for a handler that never finishes", async () => {
  const { lines, logger } = recordingLogger();
  const p = definePlugin({ name: "stuck", events: { guildCreate: () => new Promise<void>(() => undefined) } });
  const app = fw([p], { logger, drainTimeoutMs: 20 });
  const client = emitter();
  app.attach(client);
  client.emit("guildCreate", {} as never);
  await app.unload();
  assert.ok(lines.some((l) => l.level === "warn" && l.message.includes("Gave up waiting")));
  assert.throws(() => fw([p], { drainTimeoutMs: -1 }), /drainTimeoutMs/);
});

test("a hook that calls another lifecycle operation doesn't deadlock", async () => {
  const extra = definePlugin({ name: "extra" });
  const p = definePlugin({ name: "boss", onLoad: async () => { await app.disablePlugin("extra"); } });
  const app = fw([extra, p]);
  await app.load();
  assert.equal(app.isPluginEnabled("extra"), false);
});

const v1 = definePlugin({ name: "greet", version: "1.0.0", commands: [{ name: "hello", description: "Hi", run: async () => undefined }] });
const v2 = definePlugin({ name: "greet", version: "1.1.0", commands: [{ name: "hey", description: "Hey", run: async () => undefined }] });

test("reloadPlugin swaps a plugin, reloads its dependents around it, and says when commands changed", async () => {
  const order: string[] = [];
  const track = (name: string, version: string, deps?: string[]) =>
    definePlugin({ name, version, dependsOn: deps, onLoad: () => void order.push(`load ${name}@${version}`), onUnload: () => void order.push(`unload ${name}`) });
  const app = fw([track("db", "1.0.0"), track("shop", "1.0.0", ["db@^1"]), track("logs", "1.0.0")]);
  await app.load();
  order.length = 0;
  const result = await app.reloadPlugin("db", track("db", "1.2.0"));
  assert.deepEqual(order, ["unload shop", "unload db", "load db@1.2.0", "load shop@1.0.0"]);
  assert.deepEqual(result, { plugins: ["db", "shop"], commandsChanged: false });
  assert.equal(app.registry.get("db")?.definition.version, "1.2.0");

  const app2 = fw([v1]);
  await app2.load();
  const r2 = await app2.reloadPlugin("greet", v2);
  assert.equal(r2.commandsChanged, true);
  assert.deepEqual(app2.commandPayloads().map((p) => p.name), ["hey"]);
  assert.equal(app2.registry.command("hello"), undefined);
  assert.equal((await app2.reloadPlugin("greet")).commandsChanged, false, "a restart without a replacement changes nothing");
});

test("a broken or incompatible replacement is refused before anything is torn down", async () => {
  const unloaded: string[] = [];
  const db = definePlugin({ name: "db", version: "1.0.0", onUnload: () => void unloaded.push("db") });
  const shop = definePlugin({ name: "shop", dependsOn: ["db@^1.0.0"] });
  const app = fw([db, shop]);
  await app.load();
  await assert.rejects(app.reloadPlugin("db", definePlugin({ name: "db", version: "2.0.0" })), (e: unknown) => e instanceof DefinitionError && /needs plugin db@\^1\.0\.0, but db is 2\.0\.0/.test(e.message));
  await assert.rejects(app.reloadPlugin("db", definePlugin({ name: "other" })), /use unloadPlugin\(\) and loadPlugin\(\)/);
  await assert.rejects(app.reloadPlugin("db", definePlugin({ name: "db", commands: [{ name: "Bad", description: "x", run: async () => undefined }] })), DefinitionError);
  assert.deepEqual(unloaded, []);
  assert.equal(app.pluginStatus("db"), "loaded");
});

test("loadPlugin and unloadPlugin add and remove plugins at runtime", async () => {
  const seen: string[] = [];
  const app = fw([v1]);
  const client = emitter();
  app.attach(client);
  await app.load();
  await app.ready(client);
  const watcher = definePlugin({
    name: "watcher",
    dependsOn: ["greet@~1.0"],
    onReady: () => void seen.push("ready"),
    events: { guildCreate: () => void seen.push("event") },
    commands: [{ name: "watch", description: "Watch", run: async () => undefined }],
  });
  const added = await app.loadPlugin(watcher);
  assert.deepEqual(added, { plugins: ["watcher"], commandsChanged: true });
  client.emit("guildCreate", {} as never);
  await app.idle();
  assert.deepEqual(seen, ["ready", "event"]);
  await assert.rejects(app.loadPlugin(watcher), (e: unknown) => e instanceof FrameworkError && e.code === "plugin_exists");
  await assert.rejects(app.unloadPlugin("greet"), (e: unknown) => e instanceof FrameworkError && e.code === "plugin_in_use");
  const removed = await app.unloadPlugin("watcher");
  assert.equal(removed.commandsChanged, true);
  assert.equal(app.registry.get("watcher"), undefined);
  client.emit("guildCreate", {} as never);
  await app.idle();
  assert.deepEqual(seen, ["ready", "event"]);
  assert.equal((client as unknown as EventEmitter).listenerCount("guildCreate"), 0);
});

test("loadPlugin refuses a plugin whose dependency is turned off", async () => {
  const base = definePlugin({ name: "base" });
  const app = fw([base], { disabledPlugins: ["base"] });
  await assert.rejects(app.loadPlugin(definePlugin({ name: "child", dependsOn: ["base"] })), (e: unknown) => e instanceof FrameworkError && e.code === "dependency_disabled");
});
