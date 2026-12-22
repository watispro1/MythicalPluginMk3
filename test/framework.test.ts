import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { Client } from "discord.js";
import { DefinitionError, LifecycleError, MemoryConfigStore, createFramework, defineCommand, definePlugin, field, type FrameworkOptions } from "../src";
import { GUILD, OTHER, ROLE, USER, fakeAutocomplete, fakeCommand, fakeComponent, recordingLogger } from "./fakes";

const config = { greeting: field.string("hello", { maxLength: 20 }), loud: field.boolean(false) };

function setup(extra: Partial<FrameworkOptions> = {}) {
  const calls: string[] = [];
  const note = (call: string) => () => {
    calls.push(call);
    return Promise.resolve();
  };
  const store = new MemoryConfigStore();
  const hello = defineCommand<typeof config>({
    name: "hello",
    description: "Say hello",
    cooldown: 1000,
    async run(ctx) {
      const text: string = ctx.config.greeting;
      calls.push(`hello:${text}:${ctx.level}`);
      await ctx.interaction.reply({ content: ctx.customId("again", ctx.userId) });
    },
  });
  const plugin = definePlugin({
    name: "greet",
    config,
    commands: [
      hello,
      {
        name: "admin",
        description: "Admin tools",
        level: "admin",
        subcommands: [
          { name: "reset", description: "Reset", run: note("reset") },
          { name: "peek", description: "Peek", level: "everyone", run: note("peek") },
          { name: "boom", description: "Fails", run: () => Promise.reject(new Error("kaboom")) },
        ],
      },
      { name: "vip", description: "Premium only", premiumOnly: true, run: note("vip") },
      { name: "dm", description: "Guild only", guildOnly: true, run: note("dm") },
    ],
    components: [
      {
        name: "again",
        version: 2,
        accepts: [1],
        ownerArg: 0,
        label: "/hello",
        run(ctx) {
          calls.push(`again:v${ctx.version}:${ctx.args.join(",")}:${String(ctx.config.loud)}`);
          return Promise.resolve();
        },
      },
    ],
  });
  const { lines, logger } = recordingLogger();
  const fw = createFramework({ branding: { name: "Testbot" }, store, plugins: [plugin], logger, newErrorId: () => "ERR1", ...extra });
  return { fw, calls, store, lines };
}

test("options are checked and every bad one is listed", () => {
  assert.throws(
    () => createFramework({ branding: { name: "" }, store: {} as never, plugins: [], customIdPrefix: "Bad Prefix", defaultCooldownMs: -1, botOwnerIds: ["x"] }),
    (err: unknown) => err instanceof DefinitionError && err.issues.length === 5,
  );
  assert.equal(setup().fw.options.customIdPrefix, "testbot", "the prefix comes from the bot name, not a hard-coded one");
});

test("a command runs with its guild's typed config and the member's level", async () => {
  const { fw, calls } = setup();
  await fw.setPluginConfig("greet", GUILD, { greeting: "howdy" });
  const i = fakeCommand("hello");
  assert.equal(await fw.runCommand(i), true);
  assert.deepEqual(calls, ["hello:howdy:0"]);
  assert.equal(i.sent[0]?.content, `testbot:greet:again:v2:${USER}`);
  assert.equal(await fw.runCommand(fakeCommand("unknown")), false);
});

test("cooldowns block a second use with the time left and are given back when the handler fails", async () => {
  const { fw, calls } = setup();
  await fw.runCommand(fakeCommand("hello"));
  const second = fakeCommand("hello");
  await fw.runCommand(second);
  assert.match(second.sent[0]?.content ?? "", /Please wait 1s before using \/hello again/);
  assert.equal(calls.length, 1);
  assert.equal(second.sent[0]?.ephemeral, true);

  const admin = { permissions: 1n << 3n };
  await assert.rejects(fw.runCommand(fakeCommand("admin", "boom", admin)), /kaboom/);
  await assert.rejects(fw.runCommand(fakeCommand("admin", "boom", admin)), /kaboom/, "a failed run doesn't use up the cooldown");
});

test("levels gate commands and subcommands; overrides change them per guild", async () => {
  const { fw, calls } = setup();
  const denied = fakeCommand("admin", "reset");
  await fw.runCommand(denied);
  assert.match(denied.sent[0]?.content ?? "", /You need admin \(100\) to use this; you have everyone \(0\)/);
  await fw.runCommand(fakeCommand("admin", "peek"));
  await fw.runCommand(fakeCommand("admin", "reset", { permissions: 1n << 5n }));
  assert.deepEqual(calls, ["peek", "reset"]);

  await fw.setPermissionOverrides(GUILD, { roles: { [ROLE]: 100 } });
  await fw.runCommand(fakeCommand("admin", "reset", { userId: OTHER, roleIds: [ROLE] }));
  assert.deepEqual(calls, ["peek", "reset", "reset"]);
  await fw.setPermissionOverrides(GUILD, { commands: { admin: 0 } });
  await fw.runCommand(fakeCommand("admin", "reset", { userId: "200000000000000099" }));
  assert.equal(calls.length, 4);
});

test("guild-only and Premium-only commands answer privately and don't run", async () => {
  const premiumGuilds = new Set<string>();
  const { fw, calls } = setup({ premium: { isPremium: (g) => Promise.resolve(premiumGuilds.has(g)) } });
  const dm = fakeCommand("dm", null, { guildId: null });
  await fw.runCommand(dm);
  assert.match(dm.sent[0]?.content ?? "", /only works in a server/);
  const free = fakeCommand("vip");
  await fw.runCommand(free);
  assert.match(free.sent[0]?.content ?? "", /needs Testbot Premium/);
  premiumGuilds.add(GUILD);
  await fw.runCommand(fakeCommand("vip"));
  assert.deepEqual(calls, ["vip"]);
});

test("components: current and accepted versions run, the owner is enforced, the rest get a stale reply", async () => {
  const { fw, calls } = setup();
  const id = fw.customId("greet", "again", USER);
  assert.equal(await fw.runComponent(fakeComponent(id)), true);
  assert.equal(await fw.runComponent(fakeComponent(`testbot:greet:again:v1:${USER}`)), true);
  assert.deepEqual(calls, [`again:v2:${USER}:false`, `again:v1:${USER}:false`]);

  const stranger = fakeComponent(id, { userId: OTHER });
  await fw.runComponent(stranger);
  assert.match(stranger.sent[0]?.content ?? "", /belong to whoever ran \/hello/);

  for (const stale of [`testbot:greet:again:v3:${USER}`, "testbot:greet:gone:v1", "testbot:nope:again:v1", "testbot:garbage"]) {
    const i = fakeComponent(stale);
    assert.equal(await fw.runComponent(i), true, stale);
    assert.match(i.sent[0]?.content ?? "", /older version/, stale);
  }
  assert.equal(await fw.runComponent(fakeComponent("ping_refresh")), false, "other ids are left to the host");
  assert.equal(calls.length, 2);
  assert.throws(() => fw.customId("greet", "missing"), /no component "missing"/);
});

test("handleCommand answers an unexpected error with an error id and reports it", async () => {
  const seen: string[] = [];
  const { fw, lines } = setup({ onError: (_e, info) => void seen.push(`${info.errorId} ${info.where}`) });
  const i = fakeCommand("admin", "boom", { permissions: 1n << 3n });
  assert.equal(await fw.handleCommand(i), true);
  assert.equal(i.sent[0]?.content, "Something went wrong. Error ID: ERR1");
  assert.deepEqual(seen, ["ERR1 /admin"]);
  assert.ok(lines.some((l) => l.level === "error" && l.message.includes("ERR1")));
});

test("a plugin config read failure fails the run by default, or falls back to defaults when asked", async () => {
  const memory = new MemoryConfigStore();
  const pluginDown = {
    load: (g: string, p: string) => (p === "greet" ? Promise.reject(new Error("db down")) : memory.load(g, p)),
    save: () => Promise.resolve(),
    remove: () => Promise.resolve(0),
  };
  await assert.rejects(setup({ store: pluginDown }).fw.runCommand(fakeCommand("hello")), /db down/);
  const lenient = setup({ store: pluginDown, onConfigReadError: "defaults" });
  await lenient.fw.runCommand(fakeCommand("hello"));
  assert.deepEqual(lenient.calls, ["hello:hello:0"]);
  assert.ok(lenient.lines.some((l) => l.level === "warn" && l.message.includes("using defaults")));
});

test("permission overrides that can't be read refuse the run, even with the defaults fallback on", async () => {
  const broken = { load: () => Promise.reject(new Error("db down")), save: () => Promise.resolve(), remove: () => Promise.resolve(0) };
  const { fw, calls, lines } = setup({ store: broken, onConfigReadError: "defaults" });
  const i = fakeCommand("hello");
  assert.equal(await fw.runCommand(i), true);
  assert.deepEqual(calls, []);
  assert.match(i.sent[0]?.content ?? "", /can't check this server's permission settings/);
  assert.ok(lines.some((l) => l.level === "warn" && l.message.includes("refusing the run")));
  const dm = setup({ store: broken, onConfigReadError: "defaults" });
  await dm.fw.runCommand(fakeCommand("hello", null, { guildId: null }));
  assert.deepEqual(dm.calls, ["hello:hello:0"], "DMs have no overrides to read");
});

test("messages can be replaced, e.g. by a fork in another language", async () => {
  const { fw } = setup({ messages: { guildOnly: () => "Nur auf Servern." } });
  const i = fakeCommand("dm", null, { guildId: null });
  await fw.runCommand(i);
  assert.equal(i.sent[0]?.content, "Nur auf Servern.");
});

test("registration payloads come from the definitions", () => {
  const { fw } = setup();
  const payloads = fw.commandPayloads();
  const admin = payloads.find((p) => p.name === "admin");
  assert.deepEqual(admin?.options?.map((o) => o.name), ["reset", "peek", "boom"]);
  assert.deepEqual(payloads.find((p) => p.name === "dm")?.contexts, [0]);
  assert.equal(payloads.find((p) => p.name === "hello")?.contexts, undefined);
  assert.equal(fw.commandBuilder("hello").name, "hello");
});

test("plugin events are attached, errors are logged with the plugin name, and unload detaches them", async () => {
  const seen: string[] = [];
  const plugin = definePlugin({
    name: "watch",
    events: {
      guildCreate: (_ctx, guild) => void seen.push(guild.id),
      guildDelete: () => {
        throw new Error("bad handler");
      },
    },
  });
  const { lines, logger } = recordingLogger();
  const fw = createFramework({ branding: { name: "T" }, store: new MemoryConfigStore(), plugins: [plugin], logger });
  const client = new EventEmitter() as unknown as Client;
  fw.attach(client);
  client.emit("guildCreate", { id: "g1" } as never);
  client.emit("guildDelete", { id: "g1" } as never);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(seen, ["g1"]);
  assert.ok(lines.some((l) => l.level === "error" && l.message.includes("Plugin watch failed handling guildDelete")));
  assert.throws(() => fw.attach(client), /already called/);
  await fw.unload();
  client.emit("guildCreate", { id: "g2" } as never);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(seen, ["g1"]);
});

test("lifecycle hooks run for every plugin and failures are reported together", async () => {
  const order: string[] = [];
  const ok = definePlugin({ name: "ok", onLoad: () => void order.push("ok") });
  const bad = definePlugin({ name: "bad", onLoad: () => Promise.reject(new Error("no db")) });
  const worse = definePlugin({ name: "worse", onLoad: () => { throw new Error("no token"); } });
  const fw = createFramework({ branding: { name: "T" }, store: new MemoryConfigStore(), plugins: [bad, ok, worse] });
  await assert.rejects(fw.load(), (err: unknown) => {
    assert.ok(err instanceof LifecycleError);
    assert.deepEqual(err.failures.map((f) => f.plugin), ["bad", "worse"]);
    assert.match(err.message, /bad: no db/);
    return true;
  });
  assert.deepEqual(order, ["ok"], "one failing plugin doesn't stop the others");
});

test("lifecycle contexts read and write the plugin's config", async () => {
  let seen = "";
  const plugin = definePlugin({
    name: "setup",
    config: { word: field.string("a") },
    async onLoad(ctx) {
      await ctx.setConfig(GUILD, { word: "b" });
      seen = (await ctx.config(GUILD)).word;
    },
  });
  await createFramework({ branding: { name: "T" }, store: new MemoryConfigStore(), plugins: [plugin] }).load();
  assert.equal(seen, "b");
});

test("declared levels and permission-only levels for help pages", () => {
  const { fw } = setup();
  assert.equal(fw.declaredLevel("hello"), 0);
  assert.equal(fw.declaredLevel("admin"), 0, "the peek subcommand is open to everyone");
  assert.throws(() => fw.declaredLevel("nope"), /No plugin defines \/nope/);
  assert.equal(fw.levelFromPermissions(null), 0);
  assert.equal(fw.levelFromPermissions(1n << 13n), 50);
  assert.equal(fw.levelFromPermissions(1n << 3n), 100);
});

test("an owner-only component whose id lost its owner argument is refused", async () => {
  const { fw, calls } = setup();
  const i = fakeComponent("testbot:greet:again:v2");
  await fw.runComponent(i);
  assert.deepEqual(calls, []);
  assert.match(i.sent[0]?.content ?? "", /belong to whoever ran/);
});

test("autocomplete gets default config when the read fails and the fallback is on", async () => {
  let seen = "";
  const plugin = definePlugin({
    name: "auto",
    config: { word: field.string("dflt") },
    commands: [{
      name: "pick", description: "Pick", run: () => Promise.resolve(),
      autocomplete: (ctx) => { seen = ctx.config.word; return Promise.resolve(); },
    }],
  });
  // Only the plugin's own config fails; the permission overrides still load.
  const broken = {
    load: (_g: string, p: string) => (p === "auto" ? Promise.reject(new Error("db down")) : Promise.resolve(null)),
    save: () => Promise.resolve(),
    remove: () => Promise.resolve(0),
  };
  const lenient = createFramework({ branding: { name: "T" }, store: broken, plugins: [plugin], onConfigReadError: "defaults" });
  assert.equal(await lenient.autocomplete(fakeAutocomplete("pick")), true);
  assert.equal(seen, "dflt");
  const strict = createFramework({ branding: { name: "T" }, store: broken, plugins: [plugin] });
  await assert.rejects(strict.autocomplete(fakeAutocomplete("pick")), /db down/);
});

test("autocomplete gives no choices to members below the command's level", async () => {
  const asked: string[] = [];
  const plugin = definePlugin({
    name: "secret",
    commands: [{
      name: "vault", description: "Vault", level: "admin", run: () => Promise.resolve(),
      autocomplete: async (ctx) => { asked.push(ctx.userId); await ctx.interaction.respond([{ name: "hidden", value: "hidden" }]); },
    }, {
      name: "notes", description: "Notes",
      subcommands: [{ name: "read", description: "Read", run: () => Promise.resolve() }, { name: "wipe", description: "Wipe", level: "moderator", run: () => Promise.resolve() }],
      autocomplete: async (ctx) => { asked.push(ctx.interaction.options.getSubcommand(false) ?? ""); await ctx.interaction.respond([]); },
    }],
  });
  const store = new MemoryConfigStore();
  const fw = createFramework({ branding: { name: "T" }, store, plugins: [plugin] });

  const member = fakeAutocomplete("vault");
  assert.equal(await fw.autocomplete(member), true);
  assert.deepEqual(member.choices, [[]], "answered with an empty list");
  assert.deepEqual(asked, [], "the plugin's callback never ran");

  const admin = fakeAutocomplete("vault", null, { permissions: 1n << 3n });
  await fw.autocomplete(admin);
  assert.deepEqual(admin.choices, [[{ name: "hidden", value: "hidden" }]]);

  await fw.autocomplete(fakeAutocomplete("notes", "wipe"));
  await fw.autocomplete(fakeAutocomplete("notes", "read"));
  assert.deepEqual(asked, [USER, "read"], "the subcommand's own level applies");

  await fw.setPermissionOverrides(GUILD, { users: { [USER]: 100 } });
  await fw.autocomplete(fakeAutocomplete("vault"));
  assert.deepEqual(asked, [USER, "read", USER], "a user override lifts the member's level");

  const down = createFramework({
    branding: { name: "T" },
    store: { load: () => Promise.reject(new Error("db down")), save: () => Promise.resolve(), remove: () => Promise.resolve(0) },
    plugins: [plugin],
    onConfigReadError: "defaults",
  });
  const unreadable = fakeAutocomplete("vault", null, { permissions: 1n << 3n });
  await down.autocomplete(unreadable);
  assert.deepEqual(unreadable.choices, [[]], "unreadable overrides fail closed");
});
