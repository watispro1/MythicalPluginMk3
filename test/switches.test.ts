import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { Client } from "discord.js";
import { DefinitionError, FrameworkError, MemoryConfigStore, createFramework, definePlugin, field, type FrameworkOptions } from "../src";
import { GUILD, USER, fakeAutocomplete, fakeCommand, fakeComponent } from "./fakes";

const OTHER_GUILD = "100000000000000009";
const tick = () => new Promise((r) => setImmediate(r));

function setup(extra: Partial<FrameworkOptions> = {}) {
  const calls: string[] = [];
  const store = new MemoryConfigStore();
  const economy = definePlugin({
    name: "economy",
    commands: [{ name: "balance", description: "Balance", run: () => Promise.resolve(void calls.push("balance")) }],
    components: [{ name: "pay", version: 1, run: () => Promise.resolve(void calls.push("pay")) }],
    events: { guildCreate: (_ctx, guild) => void calls.push(`joined:${guild.id}`) },
    onDisable: () => void calls.push("onDisable"),
    onEnable: () => void calls.push("onEnable"),
  });
  const shop = definePlugin({
    name: "shop",
    dependsOn: ["economy"],
    commands: [{
      name: "buy", description: "Buy", run: () => Promise.resolve(void calls.push("buy")),
      autocomplete: async (ctx) => { calls.push("autocomplete"); await ctx.interaction.respond([{ name: "sword", value: "sword" }]); },
    }],
  });
  const settings = definePlugin({
    name: "settings",
    canDisable: false,
    commands: [{ name: "settings", description: "Settings", run: () => Promise.resolve(void calls.push("settings")) }],
  });
  const fw = createFramework({ branding: { name: "Testbot" }, store, plugins: [economy, shop, settings], ...extra });
  return { fw, calls, store };
}

test("a plugin turned off bot-wide answers with the disabled message and loses its listeners until turned back on", async () => {
  const { fw, calls } = setup();
  const client = new EventEmitter() as unknown as Client;
  fw.attach(client);

  await assert.rejects(fw.disablePlugin("economy"), (err: unknown) => err instanceof FrameworkError && err.code === "plugin_in_use" && /while shop depends on it/.test(err.message));
  assert.equal(await fw.disablePlugin("shop"), true);
  assert.equal(await fw.disablePlugin("economy"), true);
  assert.equal(await fw.disablePlugin("economy"), false, "already off");
  assert.equal(fw.isPluginEnabled("economy"), false);

  const cmd = fakeCommand("balance");
  assert.equal(await fw.runCommand(cmd), true);
  assert.equal(cmd.sent[0]?.content, "/balance is turned off right now.");
  const press = fakeComponent(fw.customId("economy", "pay"));
  await fw.runComponent(press);
  assert.equal(press.sent[0]?.content, "economy is turned off right now.");
  client.emit("guildCreate", { id: "g1" } as never);
  await tick();
  assert.deepEqual(calls, ["onDisable"]);

  await assert.rejects(fw.enablePlugin("shop"), /needs economy, which is turned off/);
  assert.equal(await fw.enablePlugin("economy"), true);
  client.emit("guildCreate", { id: "g2" } as never);
  await tick();
  await fw.runCommand(fakeCommand("balance"));
  assert.deepEqual(calls, ["onDisable", "onEnable", "joined:g2", "balance"]);
  assert.throws(() => fw.isPluginEnabled("nope"), /No plugin named nope/);
});

test("disabledPlugins starts plugins off, and is checked against names and dependencies", async () => {
  const { fw, calls } = setup({ disabledPlugins: ["shop"] });
  const client = new EventEmitter() as unknown as Client;
  fw.attach(client);
  assert.equal(fw.isPluginEnabled("shop"), false);
  await fw.runCommand(fakeCommand("buy"));
  assert.deepEqual(calls, []);
  await fw.enablePlugin("shop");
  await fw.runCommand(fakeCommand("buy"));
  assert.deepEqual(calls, ["buy"]);

  assert.throws(() => setup({ disabledPlugins: ["economy", "ghost"] }), (err: unknown) => {
    assert.ok(err instanceof DefinitionError);
    assert.match(err.message, /no plugin named "ghost"/);
    assert.match(err.message, /plugin shop depends on economy, so it has to start turned off too/);
    return true;
  });
});

test("a guild can turn a plugin off for itself; other guilds and canDisable: false plugins are unaffected", async () => {
  const { fw, calls } = setup();
  assert.deepEqual(await fw.setPluginEnabledIn("shop", GUILD, false), ["shop"]);
  assert.deepEqual(await fw.setPluginEnabledIn("shop", GUILD, false), ["shop"], "turning it off twice stores it once");
  assert.deepEqual(await fw.disabledPluginsIn(GUILD), ["shop"]);
  assert.equal(await fw.pluginEnabledIn("shop", GUILD), false);
  assert.equal(await fw.pluginEnabledIn("shop", OTHER_GUILD), true);
  assert.equal(await fw.pluginEnabledIn("shop", null), true, "DMs have no guild switches");

  const here = fakeCommand("buy");
  await fw.runCommand(here);
  assert.equal(here.sent[0]?.content, "/buy is turned off in this server.");
  await fw.runCommand(fakeCommand("buy", null, { guildId: OTHER_GUILD }));
  assert.deepEqual(calls, ["buy"]);

  const auto = fakeAutocomplete("buy");
  await fw.autocomplete(auto);
  assert.deepEqual(auto.choices, [[]]);
  assert.deepEqual(calls, ["buy"], "autocomplete of a plugin that is off never reaches the plugin");

  await assert.rejects(fw.setPluginEnabledIn("settings", GUILD, false), /settings can't be turned off in a guild/);
  await fw.config.update(GUILD, "_plugins", { disabled: field.list(field.string("x")) }, { disabled: ["shop", "settings"] });
  await fw.runCommand(fakeCommand("settings"));
  assert.deepEqual(calls, ["buy", "settings"], "a stored switch can't turn off a canDisable: false plugin");

  assert.deepEqual(await fw.setPluginEnabledIn("shop", GUILD, true), ["settings"]);
  await fw.runCommand(fakeCommand("buy"));
  assert.deepEqual(calls, ["buy", "settings", "buy"]);
});

test("event handlers can ask whether their plugin is on in a guild", async () => {
  const seen: string[] = [];
  const welcome = definePlugin({
    name: "welcome",
    events: {
      guildMemberAdd: async (ctx, member) => {
        if (await ctx.enabledIn(member.guild.id)) seen.push(member.guild.id);
      },
    },
  });
  const fw = createFramework({ branding: { name: "T" }, store: new MemoryConfigStore(), plugins: [welcome] });
  const client = new EventEmitter() as unknown as Client;
  fw.attach(client);
  await fw.setPluginEnabledIn("welcome", GUILD, false);
  client.emit("guildMemberAdd", { guild: { id: GUILD } } as never);
  client.emit("guildMemberAdd", { guild: { id: OTHER_GUILD } } as never);
  await tick();
  await tick();
  assert.deepEqual(seen, [OTHER_GUILD]);
});

test("onConfigChange gets the saved values, the previous ones and the changed keys", async () => {
  const changes: string[] = [];
  const plugin = definePlugin({
    name: "starboard",
    config: { threshold: field.number(3, { min: 1, integer: true }), channel: field.snowflake() },
    onConfigChange: (_ctx, change) => {
      changes.push(`${change.guildId}:${change.changed.join(",")}:${change.previous.threshold}->${change.values.threshold}`);
      if (change.values.threshold === 9) throw new Error("listener broke");
    },
  });
  const errors: string[] = [];
  const fw = createFramework({
    branding: { name: "T" },
    store: new MemoryConfigStore(),
    plugins: [plugin],
    logger: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: (m: string) => void errors.push(m) },
  });
  await fw.setPluginConfig("starboard", GUILD, { threshold: 5 });
  await fw.setPluginConfig("starboard", GUILD, { threshold: 5 });
  await assert.rejects(fw.setPluginConfig("starboard", GUILD, { threshold: 0 }));
  assert.deepEqual(await fw.setPluginConfig("starboard", GUILD, { threshold: 9 }), { threshold: 9, channel: null }, "a failing hook doesn't undo the save");
  assert.deepEqual(changes, [`${GUILD}:threshold:3->5`, `${GUILD}:threshold:5->9`], "no call when nothing changed or the patch was rejected");
  assert.ok(errors.some((m) => m.includes("Plugin starboard failed handling a config change")));
});

test("overrideConfig changes what plugins see without saving, and values that don't fit are dropped", async () => {
  let seen = "";
  const plugin = definePlugin({
    name: "tags",
    config: { maxTags: field.number(50, { min: 1, max: 500, integer: true }), prefix: field.string("!") },
    commands: [{ name: "tags", description: "Tags", run: (ctx) => Promise.resolve(void (seen = `${ctx.config.maxTags}:${ctx.config.prefix}:${ctx.configIssues.length}`)) }],
  });
  const premium = new Set([OTHER_GUILD]);
  const fw = createFramework({
    branding: { name: "T" },
    store: new MemoryConfigStore(),
    plugins: [plugin],
    overrideConfig: ({ guildId, values }) => (premium.has(guildId) ? null : { maxTags: Math.min(Number(values.maxTags), 10), bogus: true }),
  });
  await fw.setPluginConfig("tags", GUILD, { maxTags: 200 });
  await fw.runCommand(fakeCommand("tags"));
  assert.equal(seen, "10:!:1", "capped to 10, and the unknown key is reported");
  assert.deepEqual(await fw.pluginConfig("tags", GUILD), { maxTags: 10, prefix: "!" });
  assert.equal((await fw.config.get(GUILD, "tags", plugin.definition.config ?? {})).values.maxTags, 200, "the stored value is untouched");
  await fw.setPluginConfig("tags", OTHER_GUILD, { maxTags: 200 });
  await fw.runCommand(fakeCommand("tags", null, { guildId: OTHER_GUILD }));
  assert.equal(seen, "200:!:0");
  await fw.runCommand(fakeCommand("tags", null, { guildId: null }));
  assert.equal(seen, "50:!:0", "DMs get the defaults and skip the hook");
});

test("useCooldown gives plugins their own cooldowns, kept apart per plugin", async () => {
  const results: Array<number | null> = [];
  const xp = definePlugin({
    name: "xp",
    events: { messageCreate: async (ctx, message) => void results.push(await ctx.useCooldown(`grant:${message.author.id}`, 60_000)) },
    commands: [{ name: "daily", description: "Daily", run: async (ctx) => void results.push(await ctx.useCooldown(`grant:${ctx.userId}`, 60_000)) }],
  });
  const other = definePlugin({ name: "other", onLoad: async (ctx) => void results.push(await ctx.useCooldown(`grant:${USER}`, 60_000)) });
  const careless = definePlugin({ name: "careless", onLoad: async (ctx) => void (await ctx.useCooldown("k", -1)) });
  const fw = createFramework({ branding: { name: "T" }, store: new MemoryConfigStore(), plugins: [xp, other, careless] });
  const client = new EventEmitter() as unknown as Client;
  fw.attach(client);
  client.emit("messageCreate", { author: { id: USER } } as never);
  client.emit("messageCreate", { author: { id: USER } } as never);
  await tick();
  await fw.runCommand(fakeCommand("daily"));
  await assert.rejects(fw.load(), /careless: useCooldown needs a duration in milliseconds/);
  assert.equal(results[0], null);
  assert.equal(results[1], 60);
  assert.equal(results[2], 60, "commands and events of one plugin share its keys");
  assert.equal(results[3], null, "another plugin's key of the same name is separate");
});

test("attach() can't be called twice even when there is nothing to listen to", async () => {
  const fw = createFramework({ branding: { name: "T" }, store: new MemoryConfigStore(), plugins: [definePlugin({ name: "quiet" })] });
  const client = new EventEmitter() as unknown as Client;
  fw.attach(client);
  assert.throws(() => fw.attach(client), /already called/);
  await fw.unload();
  assert.doesNotThrow(() => fw.attach(client), "unload() allows attaching again");
});
