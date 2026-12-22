/** Regression tests for the edge cases fixed in 0.4.0. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { Client } from "discord.js";
import {
  ConfigService,
  DEFAULT_MESSAGES,
  DefinitionError,
  FrameworkError,
  LifecycleError,
  MemoryConfigStore,
  attachGuildLifecycle,
  createFramework,
  defineCommand,
  definePlugin,
  field,
  filterChoices,
  memberChoices,
  migrateConfig,
  safeReply,
  truncateText,
  type Repliable,
} from "../src";
import { defineModal, pagedSelectMenu, readModalFields } from "../src/ui";
import { MAX_TIMER_DELAY_MS, createConcurrencyLimiter, createScheduler, createTokenBucket, type ScheduledJobRecord, type SchedulerStore } from "../src/scheduler";
import { GUILD, fakeAutocomplete, fakeCommand, recordingLogger } from "./fakes";

const flush = () => new Promise<void>((r) => setImmediate(r));
const DAY = 24 * 60 * 60 * 1000;

function mapStore(): { saved: Map<string, ScheduledJobRecord>; store: SchedulerStore } {
  const saved = new Map<string, ScheduledJobRecord>();
  return {
    saved,
    store: {
      async list() { return [...saved.values()]; },
      async save(r) { saved.set(r.id, r); },
      async remove(id) { saved.delete(id); },
    },
  };
}

/** A Repliable that records which call was used. */
function repliable(state: { replied: boolean; deferred: boolean; ephemeral?: boolean | null }) {
  const calls: string[] = [];
  const target: Repliable = {
    ...state,
    reply: () => { calls.push("reply"); return Promise.resolve(); },
    followUp: () => { calls.push("followUp"); return Promise.resolve(); },
    editReply: () => { calls.push("editReply"); return Promise.resolve(); },
  };
  return { target, calls };
}

test("safeReply follows up after deferUpdate instead of overwriting the button's message", async () => {
  const afterUpdate = repliable({ replied: false, deferred: true, ephemeral: null });
  assert.equal(await safeReply(afterUpdate.target, "x"), true);
  assert.deepEqual(afterUpdate.calls, ["followUp"]);

  const afterDeferReply = repliable({ replied: false, deferred: true, ephemeral: true });
  await safeReply(afterDeferReply.target, "x");
  assert.deepEqual(afterDeferReply.calls, ["editReply"], "a deferReply is still edited");

  const handMade = repliable({ replied: false, deferred: true });
  await safeReply(handMade.target, "x");
  assert.deepEqual(handMade.calls, ["editReply"], "an interaction without the ephemeral field keeps the 0.3.0 behaviour");

  const fresh = repliable({ replied: false, deferred: false, ephemeral: null });
  await safeReply(fresh.target, "x");
  assert.deepEqual(fresh.calls, ["reply"]);
});

test("config patterns with g or y flags give the same answer every time", () => {
  const text = field.string("a", { pattern: /^a+$/g });
  for (let i = 0; i < 3; i++) assert.equal(text.parse("aaa").ok, true, `string pass ${i}`);
  const sticky = field.string("b", { pattern: /b/y });
  for (let i = 0; i < 3; i++) assert.equal(sticky.parse("b").ok, true, `sticky pass ${i}`);
  const map = field.record(field.number(0), {}, { keyPattern: /^\d+$/g });
  for (let i = 0; i < 3; i++) assert.equal(map.parse({ "123": 1 }).ok, true, `record pass ${i}`);
  assert.equal(map.parse({ abc: 1 }).ok, false);
});

test("config field limits are checked when the schema is built", () => {
  assert.throws(() => field.number(5, { min: 10, max: 1 }), /min \(10\) is greater than max \(1\)/);
  assert.throws(() => field.number(5, { min: Number.NaN }), /min must be a number/);
  assert.throws(() => field.string("", { minLength: 5, maxLength: 2 }), TypeError);
  assert.throws(() => field.string("", { pattern: "x" as never }), /pattern must be a RegExp/);
});

test("scheduler: a delay longer than setTimeout allows waits instead of firing at once", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let clock = 1_000_000;
  const s = createScheduler({ now: () => clock });
  const advance = async (ms: number) => { clock += ms; t.mock.timers.tick(ms); await flush(); };
  let ran = 0;
  await s.scheduleOnce("reminder", 30 * DAY, () => { ran++; });
  await advance(1);
  assert.equal(ran, 0, "did not fire at once");
  await advance(MAX_TIMER_DELAY_MS);
  assert.equal(ran, 0, "still waiting after the first 24.8 days");
  assert.equal(s.has("reminder"), true);
  await advance(30 * DAY - MAX_TIMER_DELAY_MS);
  assert.equal(ran, 1);
  assert.equal(s.has("reminder"), false);
});

test("scheduler: a handler that reschedules its own id keeps the new job and its stored record", async () => {
  const { saved, store } = mapStore();
  const s = createScheduler({ store });
  let runs = 0;
  const handler = async (): Promise<void> => {
    runs++;
    await s.scheduleOnce("daily", 60_000, handler, { n: runs });
  };
  await s.scheduleOnce("daily", 5, handler);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(runs, 1);
  assert.equal(s.has("daily"), true, "the rescheduled job is still there");
  assert.deepEqual(saved.get("daily")?.payload, { n: 1 }, "the store keeps the new record");
  s.stopAll();
});

test("scheduler: two schedules of one id racing a slow save leave one timer", async () => {
  const saved = new Map<string, ScheduledJobRecord>();
  const releases: Array<() => void> = [];
  const store: SchedulerStore = {
    async list() { return []; },
    save(r) { saved.set(r.id, r); return new Promise<void>((resolve) => releases.push(resolve)); },
    async remove(id) { saved.delete(id); },
  };
  const s = createScheduler({ store });
  const ran: string[] = [];
  const first = s.scheduleOnce("dup", 5, () => { ran.push("first"); });
  const second = s.scheduleOnce("dup", 5, () => { ran.push("second"); });
  await flush();
  for (const release of releases) release();
  await Promise.all([first, second]);
  assert.equal(s.size, 1);
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(ran, ["second"]);
});

test("scheduler: NaN, non-number and empty inputs throw instead of firing at once", async () => {
  const s = createScheduler();
  const noop = () => undefined;
  await assert.rejects(s.scheduleOnce("a", Number.NaN, noop), TypeError);
  await assert.rejects(s.scheduleOnce("a", "10" as never, noop), TypeError);
  await assert.rejects(s.scheduleInterval("a", Number.NaN, noop), TypeError);
  await assert.rejects(s.scheduleInterval("a", Infinity, noop), TypeError);
  await assert.rejects(s.scheduleOnce("  ", 10, noop), /non-empty string id/);
  await assert.rejects(s.scheduleOnce("a", 10, "nope" as never), /handler must be a function/);
  assert.equal(s.size, 0);
});

test("scheduler: restore skips malformed records", async () => {
  const { saved, store } = mapStore();
  const { lines, logger } = recordingLogger();
  saved.set("bad", { id: "bad", kind: "weekly" } as unknown as ScheduledJobRecord);
  saved.set("ok", { id: "ok", kind: "once", runAt: Number.NaN });
  const s = createScheduler({ store, logger });
  assert.equal(await s.restore(() => () => undefined), 1);
  assert.ok(lines.some((l) => l.level === "warn" && l.message.includes("malformed")));
  s.stopAll();
});

test("rate limits: NaN limits and token counts throw instead of blocking forever", () => {
  assert.throws(() => createConcurrencyLimiter(Number.NaN), /maxConcurrent must be a number/);
  assert.equal(createConcurrencyLimiter(0).max, 1);
  assert.equal(createConcurrencyLimiter(Infinity).max, Infinity);
  assert.throws(() => createTokenBucket({ capacity: Number.NaN, refillPerSecond: 1 }), /capacity/);
  assert.throws(() => createTokenBucket({ capacity: 2, refillPerSecond: Number.NaN }), /refillPerSecond/);
  const bucket = createTokenBucket({ capacity: 2, refillPerSecond: 1 });
  assert.throws(() => bucket.take(Number.NaN), /positive number/);
  assert.throws(() => bucket.take(0), /positive number/);
  assert.throws(() => bucket.take(-1), /positive number/);
});

test("modals: an optional field left empty passes its length rules", async () => {
  const read = (value: string) =>
    readModalFields({ fields: { getTextInputValue: () => value } } as never, [{ id: "note", minLength: 5, maxLength: 10 }]);
  const empty = read("   ");
  assert.equal(empty.ok, true);
  if (empty.ok) assert.equal(empty.values.note, "");
  assert.equal(read("abc").ok, false, "a short value still fails");
  const required = readModalFields({ fields: { getTextInputValue: () => "" } } as never, [{ id: "reason", required: true, minLength: 5 }]);
  assert.deepEqual(required.ok ? [] : required.errors, ["reason is required."]);

  const modal = defineModal({ name: "form", version: 1, fields: [{ id: "a" }], run: () => { throw new Error("must not run"); } });
  const replies: string[] = [];
  const warnings: string[] = [];
  await modal.run({
    interaction: { customId: "x" },
    plugin: "p",
    log: { warn: (m: string) => warnings.push(m) },
    replyPrivately: (text: string) => { replies.push(text); return Promise.resolve(true); },
  } as never);
  assert.equal(replies.length, 1, "a button pointed at a modal handler gets an answer");
  assert.equal(warnings.length, 1);
});

test("migrateConfig leaves config from a newer version alone and checks its steps", () => {
  const newer = migrateConfig({ currentVersion: 2, values: { _schemaVersion: 5, a: 1 }, migrations: {} });
  assert.equal(newer.fromNewerVersion, true);
  assert.equal(newer.migrated, false);
  assert.equal(newer.values._schemaVersion, 5, "never stamped with the older version");
  assert.equal(newer.toVersion, 5);

  const same = migrateConfig({ currentVersion: 2, values: { _schemaVersion: 2 }, migrations: {} });
  assert.equal(same.fromNewerVersion, false);
  assert.equal(same.migrated, false);

  assert.throws(() => migrateConfig({ currentVersion: 1, values: {}, migrations: { 1: () => null as never } }), /migration 1 must return an object/);
  assert.throws(() => migrateConfig({ currentVersion: 1.5, values: {}, migrations: {} }), /currentVersion/);
});

test("leaving a guild clears all of its cache, including overrides and switches", async () => {
  const p = definePlugin({ name: "notes", config: { on: field.boolean(false) } });
  const fw = createFramework({ branding: { name: "Test" }, store: new MemoryConfigStore(), plugins: [p] });
  const client = new EventEmitter() as unknown as Client;
  const detach = attachGuildLifecycle(client, fw);
  await fw.permissionOverrides(GUILD);
  await fw.disabledPluginsIn(GUILD);
  await fw.pluginConfig("notes", GUILD);
  assert.equal(fw.config.cacheSize, 3);
  client.emit("guildDelete", { id: GUILD } as never);
  assert.equal(fw.config.cacheSize, 0);
  detach();
  detach(); // a second detach is harmless
});

test("createFramework checks the options 0.3.0 let through", () => {
  const base = { branding: { name: "Test" }, store: new MemoryConfigStore(), plugins: [] };
  const bad: Array<[string, Record<string, unknown>]> = [
    ["onError", { onError: "log" }],
    ["newErrorId", { newErrorId: 5 }],
    ["configCacheTtlMs", { configCacheTtlMs: Number.NaN }],
    ["onConfigReadError", { onConfigReadError: "ignore" }],
    ["levelRules", { levelRules: { admin: [8], moderator: [] } }],
    ["premium", { premium: { isPremium: true } }],
    ["messages.guildOnly", { messages: { guildOnly: "Servers only" } }],
  ];
  for (const [path, extra] of bad) {
    assert.throws(
      () => createFramework({ ...base, ...extra }),
      (err: unknown) => err instanceof DefinitionError && err.issues.some((i) => i.path === path),
      path,
    );
  }
  const fw = createFramework({ ...base, messages: { guildOnly: undefined, unknownKey: () => "x" } as never });
  assert.equal(fw.options.messages.guildOnly(), DEFAULT_MESSAGES.guildOnly(), "undefined keeps the default");
  assert.ok(Object.isFrozen(fw.options.messages));
});

test("plugin validation reports wrong option, autocomplete and guildOnly types and repeated accepts", () => {
  const make = (extra: Record<string, unknown>, component?: Record<string, unknown>) =>
    createFramework({
      branding: { name: "Test" },
      store: new MemoryConfigStore(),
      plugins: [
        definePlugin({
          name: "p",
          commands: [{ name: "go", description: "Go", run: () => Promise.resolve(), ...extra }],
          components: component ? [{ name: "btn", version: 3, run: () => Promise.resolve(), ...component }] : [],
        }),
      ],
    });
  assert.throws(() => make({ options: "x" }), /options must be a function/);
  assert.throws(() => make({ autocomplete: true }), /autocomplete must be a function/);
  assert.throws(() => make({ guildOnly: "yes" }), /guildOnly must be true or false/);
  assert.throws(() => make({}, { accepts: [1, 1] }), /accepts lists version 1 twice/);
  assert.throws(
    () => make({ subcommands: [{ name: "a", description: "a", run: () => Promise.resolve(), options: 3 }], run: undefined }),
    /options must be a function of the subcommand builder/,
  );
});

test("default error ids are 8 characters from a cryptographic, look-alike-free alphabet", () => {
  const fw = createFramework({ branding: { name: "Test" }, store: new MemoryConfigStore(), plugins: [] });
  const ids = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const id = fw.options.newErrorId();
    assert.match(id, /^[0-9A-HJKMNP-TV-Z]{8}$/);
    ids.add(id);
  }
  assert.ok(ids.size > 190, "ids don't repeat");
});

test("text cut for Discord never splits an emoji, and member labels keep the id", () => {
  const text = `${"a".repeat(99)}😀`;
  assert.equal(text.length, 101);
  assert.equal(truncateText(text, 100), "a".repeat(99), "the half emoji is dropped");
  assert.equal(truncateText("short", 100), "short");
  const id = "123456789012345678";
  const [choice] = memberChoices([{ id, displayName: "x".repeat(150) }], "");
  assert.ok(choice);
  assert.ok(choice.name.length <= 100);
  assert.ok(choice.name.endsWith(`(${id})`));
  const page = pagedSelectMenu([{ label: `${"b".repeat(99)}😀`, value: "v" }], 0);
  assert.equal(page.options[0]?.label.length, 99);
  assert.equal(filterChoices([{ name: "", value: "x" }, { name: "ok", value: "" }, { name: "fine", value: "f" }], "").length, 1, "empty choices dropped");
  assert.equal(filterChoices(Array.from({ length: 40 }, (_, i) => ({ name: `n${i}`, value: `v${i}` })), "", Number.NaN).length, 25);
  assert.equal(pagedSelectMenu([{ label: "a", value: "a" }], Number.NaN, Number.NaN).page, 0);
});

test("an onError hook that throws or rejects still lets the member get the error reply", async () => {
  const boom = definePlugin({
    name: "boom",
    commands: [defineCommand({ name: "fail", description: "Fails", run: () => Promise.reject(new Error("handler broke")) })],
  });
  for (const onError of [() => { throw new Error("hook broke"); }, () => Promise.reject(new Error("hook broke")) as never]) {
    const { lines, logger } = recordingLogger();
    const fw = createFramework({ branding: { name: "Test" }, store: new MemoryConfigStore(), plugins: [boom], logger, newErrorId: () => "E1", onError });
    const i = fakeCommand("fail");
    assert.equal(await fw.handleCommand(i), true);
    assert.equal(i.sent[0]?.content, "Something went wrong. Error ID: E1");
    await flush();
    assert.ok(lines.some((l) => l.level === "error" && l.message.includes("onError hook failed")));
  }
});

test("autocomplete looks the command up once", async () => {
  let answered = 0;
  const p = definePlugin({
    name: "p",
    commands: [
      { name: "pick", description: "Pick", autocomplete: async (ctx) => { answered++; await ctx.interaction.respond([]); }, run: () => Promise.resolve() },
      {
        name: "multi",
        description: "Multi",
        autocomplete: async (ctx) => { answered++; await ctx.interaction.respond([]); },
        subcommands: [{ name: "a", description: "a", run: () => Promise.resolve() }],
      },
    ],
  });
  const fw = createFramework({ branding: { name: "Test" }, store: new MemoryConfigStore(), plugins: [p] });
  (fw.registry as unknown as { resolve: () => never }).resolve = () => { throw new Error("resolved twice"); };
  assert.equal(await fw.autocomplete(fakeAutocomplete("pick")), true);
  assert.equal(await fw.autocomplete(fakeAutocomplete("multi", "a")), true);
  assert.equal(answered, 2);
  const unknownSub = fakeAutocomplete("multi", "nope");
  assert.equal(await fw.autocomplete(unknownSub), true);
  assert.deepEqual(unknownSub.choices, [[]], "an unknown subcommand gets no choices");
  assert.equal(await fw.autocomplete(fakeAutocomplete("other")), false);
});

test("the config cache evicts the least recently used entry, not the oldest", async () => {
  const store = new MemoryConfigStore();
  const service = new ConfigService(store, { maxEntries: 2 });
  await service.get(GUILD, "a", {});
  await service.get(GUILD, "b", {});
  await service.get(GUILD, "a", {}); // a is now the most recent
  await service.get(GUILD, "c", {}); // evicts b
  const loads = store.loads;
  await service.get(GUILD, "a", {});
  assert.equal(store.loads, loads, "a stayed cached");
  await service.get(GUILD, "b", {});
  assert.equal(store.loads, loads + 1, "b was evicted");
  assert.throws(() => new ConfigService(store, { ttlMs: Number.NaN }), /ttlMs/);
  assert.throws(() => new ConfigService(store, { maxEntries: Number.NaN }), /maxEntries/);
});

test("framework errors carry a cause and serialise for structured loggers", () => {
  const root = new Error("root");
  const err = new FrameworkError("too_many_commands", "Too many", { cause: root });
  assert.equal(err.cause, root);
  assert.deepEqual(JSON.parse(JSON.stringify(err)), { name: "FrameworkError", code: "too_many_commands", message: "[mythicalpluginmk3] Too many" });
  const life = new LifecycleError("onLoad", [{ plugin: "a", error: root }]);
  assert.equal(life.cause, root);
});
