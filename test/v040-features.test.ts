/** The features added in 0.4.0. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { Client } from "discord.js";
import {
  CooldownTracker,
  ERROR_CODES,
  FRAMEWORK_VERSION,
  FrameworkError,
  MAX_SLASH_COMMANDS,
  MemoryConfigStore,
  attachGuildLifecycle,
  commandPayloadHash,
  createFramework,
  defaultsOf,
  defineCommand,
  definePlugin,
  exportGuildData,
  field,
  registerCommands,
  truncateText,
} from "../src";
import { MAX_TIMER_DELAY_MS, createConcurrencyLimiter, createScheduler, createTokenBucket } from "../src/scheduler";
import { GUILD, ROLE, fakeCommand, recordingLogger } from "./fakes";

const flush = () => new Promise<void>((r) => setImmediate(r));

test("the new constants and helpers are exported from the package root", () => {
  assert.equal(MAX_SLASH_COMMANDS, 100);
  assert.equal(MAX_TIMER_DELAY_MS, 2_147_483_647);
  assert.equal(typeof commandPayloadHash, "function");
  assert.equal(typeof truncateText, "function");
  assert.equal(typeof exportGuildData, "function");
  assert.equal(ERROR_CODES.tooManyCommands, "too_many_commands");
});

test("field.nullable takes null or the inner field's value", () => {
  const channel = field.nullable(field.snowflake());
  const limit = field.nullable(field.number(5, { min: 1, max: 10 }), 3);
  assert.equal(defaultsOf({ channel, limit }).channel, null);
  assert.equal(defaultsOf({ channel, limit }).limit, 3);
  assert.deepEqual(limit.parse(null), { ok: true, value: null });
  assert.deepEqual(limit.parse(7), { ok: true, value: 7 });
  assert.equal(limit.parse(50).ok, false, "the inner rules still apply");
  assert.equal(limit.parse("7").ok, false);
  assert.equal(limit.kind, "nullable number");
});

test("scheduler: has, get and size", async () => {
  let clock = 1000;
  const s = createScheduler({ now: () => clock });
  assert.equal(s.size, 0);
  await s.scheduleOnce("a", 500, () => undefined, { x: 1 });
  await s.scheduleInterval("b", 1000, () => undefined);
  assert.equal(s.size, 2);
  assert.equal(s.has("a"), true);
  assert.equal(s.has("zzz"), false);
  assert.deepEqual(s.get("a"), { id: "a", kind: "once", runAt: 1500, payload: { x: 1 } });
  assert.equal(s.get("b")?.intervalMs, 1000);
  assert.equal(s.get("zzz"), undefined);
  clock = 0;
  await s.cancel("a");
  assert.equal(s.size, 1);
  s.stopAll();
  assert.equal(s.size, 0);
});

test("scheduler: allowOverlap false skips a tick while the last run is still going", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let clock = 0;
  const advance = async (ms: number) => { clock += ms; t.mock.timers.tick(ms); await flush(); };
  const { lines, logger } = recordingLogger();
  const strict = createScheduler({ allowOverlap: false, logger, now: () => clock });
  let finish: () => void = () => undefined;
  let runs = 0;
  await strict.scheduleInterval("slow", 100, () => {
    runs++;
    return new Promise<void>((r) => { finish = r; });
  });
  await advance(100);
  assert.equal(runs, 1);
  await advance(100);
  assert.equal(runs, 1, "skipped while running");
  assert.ok(lines.some((l) => l.level === "warn" && l.message.includes("still running")));
  assert.equal(strict.get("slow")?.runAt, 300, "runAt moves forward after every tick");
  finish();
  await flush();
  await advance(100);
  assert.equal(runs, 2);
  strict.stopAll();

  const loose = createScheduler({ now: () => clock });
  let overlapping = 0;
  await loose.scheduleInterval("slow", 100, () => { overlapping++; return new Promise<void>(() => undefined); });
  await advance(100);
  await advance(100);
  assert.equal(overlapping, 2, "the default still overlaps, as in 0.3.0");
  loose.stopAll();
});

test("token bucket msUntil says how long to wait", () => {
  let clock = 0;
  const bucket = createTokenBucket({ capacity: 2, refillPerSecond: 1, now: () => clock });
  assert.equal(bucket.msUntil(), 0);
  bucket.take(2);
  assert.equal(bucket.msUntil(), 1000);
  assert.equal(bucket.msUntil(2), 2000);
  assert.equal(bucket.msUntil(3), Infinity, "more than the capacity never fits");
  clock = 400;
  assert.equal(bucket.msUntil(), 600);
  assert.throws(() => bucket.msUntil(0), /positive number/);
  const empty = createTokenBucket({ capacity: 1, refillPerSecond: 0, now: () => clock });
  empty.take();
  assert.equal(empty.msUntil(), Infinity, "a bucket that never refills");
});

test("concurrency limiter reports pending calls", async () => {
  const limiter = createConcurrencyLimiter(1);
  const gates: Array<() => void> = [];
  const runs = Array.from({ length: 3 }, () => limiter.run(() => new Promise<void>((r) => gates.push(r))));
  await flush();
  assert.equal(limiter.active, 1);
  assert.equal(limiter.pending, 2);
  while (limiter.active || limiter.pending) {
    gates.shift()?.();
    await flush();
  }
  await Promise.all(runs);
  assert.equal(limiter.pending, 0);
  await assert.rejects(limiter.run("x" as never), /needs a function/);
});

test("CooldownTracker remaining and clear", () => {
  const cd = new CooldownTracker();
  cd.reserve("ping:user:1", 1000, 0);
  cd.reserve("ping:user:2", 1000, 0);
  cd.reserve("shop#daily", 5000, 0);
  assert.equal(cd.remaining("ping:user:1", 400), 600);
  assert.equal(cd.remaining("ping:user:1", 2000), 0);
  assert.equal(cd.remaining("unknown", 0), 0);
  assert.equal(cd.size, 3, "remaining starts nothing");
  assert.equal(cd.clear("ping:"), 2);
  assert.equal(cd.remaining("ping:user:1", 400), 0);
  assert.equal(cd.clear("nothing:"), 0);
  assert.equal(cd.clear(), 1);
  assert.equal(cd.size, 0);
});

test("commandPayloadHash is stable, ignores order and changes with the commands", () => {
  const a = { name: "a", description: "First", options: [{ name: "x", type: 3 }] };
  const b = { name: "b", description: "Second" };
  const hash = commandPayloadHash([a, b]);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(commandPayloadHash([b, a]), hash, "command order doesn't matter");
  assert.equal(commandPayloadHash([{ description: "First", options: [{ type: 3, name: "x" }], name: "a" }, b]), hash, "key order doesn't matter");
  assert.equal(commandPayloadHash([a, b, undefined].filter(Boolean)), hash);
  assert.notEqual(commandPayloadHash([{ ...a, description: "Changed" }, b]), hash);
  assert.notEqual(commandPayloadHash([a]), hash);
  const fw = createFramework({
    branding: { name: "Test" },
    store: new MemoryConfigStore(),
    plugins: [definePlugin({ name: "p", commands: [defineCommand({ name: "ping", description: "Pong", run: () => Promise.resolve() })] })],
  });
  assert.equal(commandPayloadHash(fw.commandPayloads()), commandPayloadHash(fw.commandPayloads()));
});

test("registerCommands refuses more than 100 slash commands and bad ids before calling Discord", async () => {
  let puts = 0;
  const rest = { put: () => { puts++; return Promise.resolve(); } };
  const app = "123456789012345678";
  const slash = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `c${i}`, description: "d" }));
  await assert.rejects(
    registerCommands(rest, app, slash(101), { scope: "global" }),
    (err: unknown) => err instanceof FrameworkError && err.code === "too_many_commands",
  );
  assert.equal(puts, 0);
  const withUserCommands = [...slash(100), { name: "Profile", type: 2 }, { name: "Quote", type: 3 }];
  assert.equal(await registerCommands(rest, app, withUserCommands as never, { scope: "global" }), 102, "user and message commands don't count");
  assert.equal(puts, 1);
  await assert.rejects(registerCommands(rest, "abc", [], { scope: "global" }), /invalid application id/);
  await assert.rejects(registerCommands(rest, app, [], { scope: "guild", guildId: "x" }), /invalid guild id/);
  assert.equal(puts, 1);
});

test("diagnostics report enabled plugins, components, the config cache and active cooldowns", async () => {
  const a = definePlugin({
    name: "a",
    config: { on: field.boolean(true) },
    commands: [defineCommand({ name: "ping", description: "Pong", cooldown: 5000, run: (ctx) => ctx.interaction.reply({ content: "pong" }).then(() => undefined) })],
    components: [{ name: "btn", version: 1, run: () => Promise.resolve() }],
  });
  const b = definePlugin({ name: "b" });
  const fw = createFramework({ branding: { name: "Test" }, store: new MemoryConfigStore(), plugins: [a, b], disabledPlugins: ["b"] });
  const before = fw.diagnostics();
  assert.equal(before.configCacheSize, 0);
  assert.equal(before.activeCooldowns, 0);
  assert.deepEqual(before.enabledPlugins, ["a"]);
  assert.deepEqual(before.disabledPlugins, ["b"]);
  assert.equal(before.componentCount, 1);
  assert.equal(before.commandCount, 1);
  await fw.runCommand(fakeCommand("ping"));
  const after = fw.diagnostics();
  assert.equal(after.activeCooldowns, 1);
  assert.ok(after.configCacheSize >= 1);
});

test("exportGuildData returns what a guild stored, as saved", async () => {
  const greet = definePlugin({ name: "greet", config: { greeting: field.string("hi") } });
  const quiet = definePlugin({ name: "quiet", config: { on: field.boolean(false) } });
  const fw = createFramework({ branding: { name: "Test" }, store: new MemoryConfigStore(), plugins: [greet, quiet], newErrorId: () => "X" });
  const empty = await fw.exportGuildData(GUILD);
  assert.deepEqual(empty.plugins, {});
  assert.equal(empty.permissions, null);
  assert.equal(empty.pluginSwitches, null);

  await fw.setPluginConfig("greet", GUILD, { greeting: "Hello" });
  await fw.setPermissionOverrides(GUILD, { roles: { [ROLE]: 50 } });
  await fw.setPluginEnabledIn("quiet", GUILD, false);
  const data = await fw.exportGuildData(GUILD);
  assert.equal(data.guildId, GUILD);
  assert.deepEqual(data.framework, { name: "mythicalpluginmk3", version: FRAMEWORK_VERSION });
  assert.ok(!Number.isNaN(Date.parse(data.exportedAt)));
  assert.deepEqual(data.plugins, { greet: { greeting: "Hello" } }, "quiet never saved config, so it is left out");
  assert.deepEqual((data.permissions as { roles: unknown }).roles, { [ROLE]: 50 });
  assert.deepEqual(data.pluginSwitches, { disabled: ["quiet"] });
  (data.plugins.greet as Record<string, unknown>).greeting = "mutated";
  assert.equal((await fw.pluginConfig("greet", GUILD)).greeting, "Hello", "the export is a copy");

  await assert.rejects(fw.exportGuildData("not-a-guild"), /Invalid guild id/);
  const fixed = await exportGuildData(fw, GUILD, () => 0);
  assert.equal(fixed.exportedAt, "1970-01-01T00:00:00.000Z");
});

test("purgeOnLeave deletes a guild's stored data when the bot is removed; it is off by default", async () => {
  const p = definePlugin({ name: "notes", config: { text: field.string("") } });
  for (const purge of [false, true]) {
    const fw = createFramework({ branding: { name: "Test" }, store: new MemoryConfigStore(), plugins: [p] });
    const client = new EventEmitter() as unknown as Client;
    const left: string[] = [];
    const detach = attachGuildLifecycle(client, fw, { purgeOnLeave: purge, onGuildLeave: (g) => { left.push(g.id); } });
    await fw.setPluginConfig("notes", GUILD, { text: "keep?" });
    await fw.setPermissionOverrides(GUILD, { users: {} });
    client.emit("guildDelete", { id: GUILD } as never);
    await new Promise((r) => setTimeout(r, 15));
    assert.deepEqual(left, [GUILD], "onGuildLeave runs either way");
    const data = await fw.exportGuildData(GUILD);
    if (purge) {
      assert.deepEqual(data.plugins, {});
      assert.equal(data.permissions, null);
    } else {
      assert.deepEqual(data.plugins, { notes: { text: "keep?" } });
    }
    detach();
  }
});

test("a failed purge is logged and onGuildLeave still runs", async () => {
  const { lines, logger } = recordingLogger();
  const store = new MemoryConfigStore();
  store.remove = () => Promise.reject(new Error("db down"));
  const fw = createFramework({ branding: { name: "Test" }, store, plugins: [], logger });
  const client = new EventEmitter() as unknown as Client;
  let left = false;
  attachGuildLifecycle(client, fw, { purgeOnLeave: true, onGuildLeave: () => { left = true; } });
  client.emit("guildDelete", { id: GUILD } as never);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(left, true);
  assert.ok(lines.some((l) => l.level === "error" && l.message.includes("Could not delete stored data")));
});
