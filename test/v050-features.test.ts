/** 0.5.0: version ranges, scoped logger, onError, config validation, semver and the /testing harness. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { Client } from "discord.js";
import {
  ConfigValidationError,
  MemoryConfigStore,
  PluginRegistry,
  createFramework,
  createScopedLogger,
  definePlugin,
  field,
  formatHealth,
  parseDependency,
  satisfies,
  validatePlugin,
} from "../src";
import { changedKeys } from "../src/runtime/lifecycle";
import { createTestHarness, mockCommand, recordingLogger, TEST_IDS } from "../src/testing";

test("dependsOn accepts version ranges and checks them against the dependency's version", () => {
  assert.deepEqual(parseDependency("economy@^1.2.0"), { name: "economy", range: "^1.2.0" });
  assert.deepEqual(parseDependency("db"), { name: "db", range: null });
  const db = (version?: string) => definePlugin({ name: "db", version });
  const shop = (dep: string) => definePlugin({ name: "shop", dependsOn: [dep] });
  assert.doesNotThrow(() => new PluginRegistry([shop("db@>=1.2 <2"), db("1.4.0")]));
  assert.throws(() => new PluginRegistry([shop("db@^2"), db("1.4.0")]), /needs plugin db@\^2, but db is 1\.4\.0/);
  assert.throws(() => new PluginRegistry([shop("db@^1"), db()]), /db declares no version/);
  assert.match(validatePlugin(shop("db@not-a-range")).map((i) => i.message).join("\n"), /isn't valid semver/);
  assert.match(validatePlugin(definePlugin({ name: "x", dependsOn: ["db", "db@^1"] })).map((i) => i.message).join("\n"), /lists plugin db twice/);
  assert.match(validatePlugin(definePlugin({ name: "x", version: "1.0" })).map((i) => i.message).join("\n"), /semver version/);
  assert.match(validatePlugin(definePlugin({ name: "x", onError: 5 as never })).map((i) => `${i.path} ${i.message}`).join("\n"), /onError must be a function/);
});

test("semver ranges behave like npm's for the common forms", () => {
  const yes: [string, string][] = [["1.2.3", "^1.0.0"], ["0.2.5", "^0.2.1"], ["1.2.9", "~1.2.3"], ["1.9.0", "1.x"], ["2.1.0", "1.x || 2.x"], ["1.4.0", "1.0.0 - 1.4"], ["3.0.0", "*"], ["1.0.0-beta.2", "^1.0.0-beta.1"]];
  const no: [string, string][] = [["2.0.0", "^1.0.0"], ["0.3.0", "^0.2.1"], ["0.0.4", "^0.0.3"], ["1.3.0", "~1.2.3"], ["1.0.0-beta", "^1.0.0"], ["1.0.1-beta", "^1.0.0-beta.1"], ["1.2.3", "garbage"], ["x", "*"]];
  for (const [v, r] of yes) assert.ok(satisfies(v, r), `${v} satisfies ${r}`);
  for (const [v, r] of no) assert.ok(!satisfies(v, r), `${v} does not satisfy ${r}`);
});

test("plugin contexts get a scoped logger: a [name] prefix, or child({ plugin }) when the host logger has one", async () => {
  const { lines, logger } = recordingLogger();
  const scoped = createScopedLogger(logger, "greet");
  scoped.warn("careful", 1);
  assert.deepEqual(lines[0], { level: "warn", message: "[greet] careful", args: [1] });

  const children: unknown[] = [];
  const pino = { ...logger, child: (b: unknown) => { children.push(b); return logger; } };
  const p = definePlugin({ name: "greet", onLoad: (ctx) => ctx.log.info("loaded") });
  const app = createFramework({ branding: { name: "T" }, store: new MemoryConfigStore(), plugins: [p], logger: pino });
  await app.load();
  assert.deepEqual(children, [{ plugin: "greet" }]);
  assert.equal(app.pluginLogger("greet"), app.pluginLogger("greet"), "one logger per plugin");
});

test("onError hears about event, listener and command failures; its own failure is only logged", async () => {
  const heard: string[] = [];
  const p = definePlugin({
    name: "fragile",
    events: { guildCreate: () => { throw new Error("event broke"); } },
    commands: [{ name: "boom", description: "Boom", run: async () => { throw new Error("command broke"); } }],
    onLoad: (ctx) => void ctx.on("guildDelete", () => { throw new Error("listener broke"); }),
    onError: (_ctx, error, info) => {
      heard.push(`${info.where}: ${(error as Error).message}`);
      if (info.where.startsWith("listener")) throw new Error("hook broke");
    },
  });
  const h = await createTestHarness({ plugins: [p] });
  await h.emit("guildCreate", {} as never);
  await h.emit("guildDelete", {} as never);
  const res = await h.command("boom");
  assert.match(String(res.error), /command broke/);
  assert.deepEqual(heard, ["event guildCreate: event broke", "listener guildDelete: listener broke", "command /boom: command broke"]);
  assert.ok(h.logs.some((l) => l.message.includes("onError hook failed")));
  const health = h.framework.health().plugins[0]!;
  assert.equal(health.errors, 3);
  assert.equal(health.lastError?.where, "command /boom");
  assert.match(formatHealth(h.framework.health()), /fragile: loaded, \d listener\(s\), 3 error\(s\)/);
  await h.dispose();
});

test("validateConfig rejects a save across fields, and nothing is saved", async () => {
  const p = definePlugin({
    name: "range",
    config: { min: field.integer(1, { min: 0 }), max: field.integer(10) },
    validateConfig: (v) => (v.min > v.max ? "min must not be above max" : undefined),
  });
  const app = createFramework({ branding: { name: "T" }, store: new MemoryConfigStore(), plugins: [p] });
  await assert.rejects(app.setPluginConfig("range", "100000000000000001", { min: 20 }), (e: unknown) => e instanceof ConfigValidationError && /min must not be above max/.test(e.message));
  assert.deepEqual(await app.pluginConfig("range", "100000000000000001"), { min: 1, max: 10 });
  await app.setPluginConfig("range", "100000000000000001", { min: 5 });
  await assert.rejects(app.setPluginConfig("range", "100000000000000001", null as never), /must be an object of settings/);
  await assert.rejects(app.setPluginConfig("range", "100000000000000001", [] as never), /must be an object of settings/);
});

test("field defaults are frozen copies, so one handler can't change every guild's default", () => {
  const shared = ["a"];
  const f = field.list(field.string("x"), shared);
  shared.push("b");
  assert.deepEqual(f.default, ["a"]);
  assert.throws(() => (f.default as string[]).push("c"), TypeError);
  const r = field.record(field.number(0), { a: 1 });
  assert.ok(Object.isFrozen(r.default));
});

test("field.custom and field.integer", () => {
  const color = field.custom("#5865f2", (v) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? null : "expected a colour like #5865f2"), "color");
  assert.deepEqual(color.parse("#ffffff"), { ok: true, value: "#ffffff" });
  assert.deepEqual(color.parse("red"), { ok: false, error: "expected a colour like #5865f2" });
  assert.throws(() => field.custom("bad", () => "nope"), /Default for custom field is invalid/);
  const throwing = field.custom(1, (v) => { if (v !== 1) throw new Error("only one"); });
  assert.deepEqual(throwing.parse(2), { ok: false, error: "only one" });
  assert.deepEqual(field.integer(2, { min: 1 }).parse(1.5), { ok: false, error: "expected a whole number" });
});

test("changedKeys ignores the order of a record's keys", () => {
  assert.deepEqual(changedKeys({ r: { a: 1, b: 2 }, n: 1 }, { r: { b: 2, a: 1 }, n: 2 }), ["n"]);
  assert.deepEqual(changedKeys({ l: [1, 2] }, { l: [2, 1] }), ["l"]);
});

test("the test harness runs commands with options, components, modals, autocomplete and events", async () => {
  const events: string[] = [];
  const p = definePlugin({
    name: "greet",
    config: { greeting: field.string("Hello") },
    commands: [
      {
        name: "hello",
        description: "Hi",
        run: async (ctx) => {
          const name = ctx.interaction.options.getString("name") ?? "you";
          await ctx.interaction.reply({ content: `${ctx.config.greeting}, ${name}!`, components: [], allowedMentions: { parse: [] }, flags: 64 });
        },
        autocomplete: async (ctx) => ctx.interaction.respond([{ name: `${ctx.interaction.options.getFocused()}!`, value: "x" }]),
      },
    ],
    components: [
      { name: "again", version: 1, ownerArg: 0, run: async (ctx) => void (await ctx.interaction.reply(`again ${ctx.args[0]}`)) },
      { name: "pick", version: 1, run: async (ctx) => void (ctx.interaction.isStringSelectMenu() && (await ctx.interaction.update({ content: ctx.interaction.values.join(",") }))) },
      { name: "form", version: 1, run: async (ctx) => void (ctx.interaction.isModalSubmit() && (await ctx.interaction.reply(ctx.interaction.fields.getTextInputValue("title")))) },
    ],
    events: { guildCreate: async (_ctx, g) => { await new Promise((r) => setTimeout(r, 5)); events.push(g.id); } },
  });
  const h = await createTestHarness({ plugins: [p] });
  const res = await h.command("hello", { options: { name: "Ada" } });
  assert.equal(res.handled, true);
  assert.equal(res.lastReply, "Hello, Ada!");
  assert.equal(res.replies[0]?.ephemeral, true);
  await h.framework.setPluginConfig("greet", TEST_IDS.guild, { greeting: "Hey" });
  assert.equal((await h.command("hello")).lastReply, "Hey, you!");
  assert.equal((await h.command("nope")).handled, false);

  const id = h.framework.customId("greet", "again", TEST_IDS.user);
  assert.equal((await h.press(id)).lastReply, `again ${TEST_IDS.user}`);
  assert.match((await h.press(id, { userId: TEST_IDS.otherUser })).lastReply ?? "", /belong to whoever ran/);
  assert.equal((await h.select(h.framework.customId("greet", "pick"), ["a", "b"])).lastReply, "a,b");
  assert.equal((await h.submitModal(h.framework.customId("greet", "form"), { title: "Report" })).lastReply, "Report");
  assert.deepEqual(await h.autocomplete("hello", "Ad"), [{ name: "Ad!", value: "x" }]);
  await h.emit("guildCreate", { id: "g1" } as never);
  assert.deepEqual(events, ["g1"], "emit() waits for async handlers");
  assert.equal(mockCommand("x", { guildId: null }).guildId, null);
  await h.dispose();
});

test("framework.idle() waits for handlers on a plain EventEmitter client", async () => {
  const seen: string[] = [];
  const p = definePlugin({ name: "watch", events: { guildCreate: () => void seen.push("x") } });
  const app = createFramework({ branding: { name: "T" }, store: new MemoryConfigStore(), plugins: [p] });
  const client = new EventEmitter() as unknown as Client;
  app.attach(client);
  client.emit("guildCreate", {} as never);
  assert.equal(await app.idle(1000), true);
  assert.deepEqual(seen, ["x"]);
});
