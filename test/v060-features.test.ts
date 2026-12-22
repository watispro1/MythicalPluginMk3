import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApplicationCommandOptionType, ApplicationCommandType, ButtonStyle, Locale, PermissionFlagsBits } from "discord.js";
import {
  DefinitionError,
  ERROR_CODES,
  FrameworkError,
  JsonFileConfigStore,
  MAX_MESSAGE_CONTEXT_MENUS,
  MAX_USER_CONTEXT_MENUS,
  MemoryConfigStore,
  createFramework,
  defineContextMenu,
  defineEventKey,
  definePlugin,
  defineServiceKey,
  diffCommands,
  formatMetrics,
  registerCommands,
  syncCommands,
} from "../src";
import { confirmButtons, paginateItems, paginationButtons } from "../src/ui";
import { TEST_IDS, createTestHarness } from "../src/testing";

test("inter-plugin services: provides(), ctx.service(), requireService(), and hot reload refresh", async () => {
  interface EconomyService {
    readonly version: number;
    balance(userId: string): number;
  }
  const ECONOMY = defineServiceKey<EconomyService>("economy");

  const makeEconomy = (version: number) =>
    definePlugin({
      name: "economy",
      version: `${version}.0.0`,
      provides: () => ({ version, balance: () => version * 100 }),
    });

  const seenOnLoad: number[] = [];
  const shop = definePlugin({
    name: "shop",
    dependsOn: ["economy@^1.0.0"],
    onLoad(ctx) {
      seenOnLoad.push(ctx.requireService(ECONOMY).version);
    },
    commands: [
      {
        name: "buy",
        description: "Check balance from economy service",
        async run(ctx) {
          const eco = ctx.requireService(ECONOMY);
          await ctx.interaction.reply(`v${eco.version}:${eco.balance(ctx.userId)}`);
        },
      },
    ],
  });

  const h = await createTestHarness({ plugins: [shop, makeEconomy(1)] });
  assert.deepEqual(seenOnLoad, [1]);
  assert.equal(h.framework.service(ECONOMY)?.version, 1);
  assert.equal((await h.command("buy")).lastReply, "v1:100");

  // Reloading economy refreshes the service and reloads shop after it.
  await h.framework.reloadPlugin("economy", makeEconomy(1));
  assert.deepEqual(seenOnLoad, [1, 1]);

  // Unloading clears the service.
  await h.dispose();
  assert.equal(h.framework.service(ECONOMY), undefined);
  assert.throws(
    () => h.framework.requireService(ECONOMY),
    (e: unknown) => e instanceof FrameworkError && e.code === ERROR_CODES.serviceUnavailable,
  );
});

test("subcommand groups: build, resolve, gate inheritance, autocomplete, and declaredLevel", async () => {
  const seen: string[] = [];
  const plugin = definePlugin({
    name: "cfg",
    commands: [
      {
        name: "config",
        description: "Server config",
        level: "moderator",
        subcommandGroups: [
          {
            name: "channel",
            description: "Channel settings",
            level: "admin",
            subcommands: [
              {
                name: "set",
                description: "Set a channel",
                options: (s) => s.addStringOption((o) => o.setName("name").setDescription("Channel name")),
                async run(ctx) {
                  seen.push(ctx.commandPath);
                  await ctx.interaction.reply(`set:${ctx.interaction.options.getString("name") ?? ""}`);
                },
              },
              {
                name: "view",
                description: "View channels",
                level: "everyone",
                async run(ctx) {
                  seen.push(ctx.commandPath);
                  await ctx.interaction.reply("viewing");
                },
              },
            ],
          },
        ],
        async autocomplete(ctx) {
          await ctx.interaction.respond([{ name: "general", value: "general" }]);
        },
      },
    ],
  });

  const h = await createTestHarness({ plugins: [plugin] });
  const payloads = h.framework.commandPayloads();
  assert.equal(payloads.length, 1);
  const groupOpt = (payloads[0] as { options?: Array<{ name: string; type: number; options?: Array<{ name: string }> }> }).options?.[0];
  assert.equal(groupOpt?.name, "channel");
  assert.equal(groupOpt?.type, ApplicationCommandOptionType.SubcommandGroup);
  assert.deepEqual(groupOpt?.options?.map((o) => o.name), ["set", "view"]);

  // declaredLevel picks the lowest level across groups and subcommands (everyone = 0).
  assert.equal(h.framework.declaredLevel("config"), 0);

  // "config channel set" inherits admin from the group.
  const denied = await h.command("config channel set", { options: { name: "logs" } });
  assert.match(denied.lastReply ?? "", /admin/);

  const ok = await h.command("config channel set", {
    options: { name: "logs" },
    permissions: PermissionFlagsBits.ManageGuild,
  });
  assert.equal(ok.lastReply, "set:logs");

  // "config channel view" overrides level down to everyone.
  const view = await h.command("config channel view");
  assert.equal(view.lastReply, "viewing");
  assert.deepEqual(seen, ["config channel set", "config channel view"]);

  // Autocomplete respects group/subcommand level.
  const deniedChoices = await h.autocomplete("config", "g", { subcommandGroup: "channel", subcommand: "set" });
  assert.deepEqual(deniedChoices, []);
  const okChoices = await h.autocomplete("config", "g", { subcommandGroup: "channel", subcommand: "view" });
  assert.equal(okChoices.length, 1);
  await h.dispose();
});

test("context menus: user and message menus register, dispatch, and enforce Discord limits", async () => {
  const userInfo = defineContextMenu({
    name: "User Info",
    kind: "user",
    guildOnly: true,
    async run(ctx) {
      await ctx.interaction.reply(`user:${ctx.commandName}:${ctx.interaction.targetId}`);
    },
  });
  const reportMsg = defineContextMenu({
    name: "Report Message",
    kind: "message",
    level: "moderator",
    async run(ctx) {
      await ctx.interaction.reply(`msg:${ctx.commandName}:${ctx.interaction.targetId}`);
    },
  });

  const plugin = definePlugin({
    name: "menus",
    contextMenus: [userInfo, reportMsg],
  });

  const h = await createTestHarness({ plugins: [plugin] });
  const payloads = h.framework.allCommandPayloads();
  assert.equal(payloads.length, 2);
  assert.equal(payloads[0]?.type, ApplicationCommandType.User);
  assert.equal(payloads[1]?.type, ApplicationCommandType.Message);

  const uRes = await h.userMenu("User Info", { targetId: TEST_IDS.otherUser });
  assert.equal(uRes.handled, true);
  assert.equal(uRes.lastReply, `user:User Info:${TEST_IDS.otherUser}`);

  const dmBlocked = await h.userMenu("User Info", { guildId: null });
  assert.match(dmBlocked.lastReply ?? "", /only works in a server/);

  const mDenied = await h.messageMenu("Report Message");
  assert.match(mDenied.lastReply ?? "", /moderator/);

  const mOk = await h.messageMenu("Report Message", { permissions: PermissionFlagsBits.ManageMessages });
  assert.match(mOk.lastReply ?? "", /^msg:Report Message:/);

  // registerCommands enforces Discord's 5-user and 5-message limits.
  const rest = { put: async () => undefined };
  const tooManyUsers = Array.from({ length: MAX_USER_CONTEXT_MENUS + 1 }, (_, i) => ({ name: `U${i}`, type: ApplicationCommandType.User as const }));
  await assert.rejects(
    () => registerCommands(rest, TEST_IDS.bot, tooManyUsers, { scope: "global" }),
    (e: unknown) => e instanceof FrameworkError && e.code === ERROR_CODES.tooManyCommands,
  );
  const tooManyMessages = Array.from({ length: MAX_MESSAGE_CONTEXT_MENUS + 1 }, (_, i) => ({ name: `M${i}`, type: ApplicationCommandType.Message as const }));
  await assert.rejects(
    () => registerCommands(rest, TEST_IDS.bot, tooManyMessages, { scope: "global" }),
    (e: unknown) => e instanceof FrameworkError && e.code === ERROR_CODES.tooManyCommands,
  );
  await h.dispose();
});

test("botPermissions gate refuses runs when appPermissions is missing required bits", async () => {
  const plugin = definePlugin({
    name: "mod",
    commands: [
      {
        name: "ban",
        description: "Ban a member",
        botPermissions: [PermissionFlagsBits.BanMembers, PermissionFlagsBits.ManageMessages],
        async run(ctx) {
          await ctx.interaction.reply("banned");
        },
      },
    ],
  });

  const h = await createTestHarness({ plugins: [plugin] });
  const missing = await h.command("ban", { appPermissions: PermissionFlagsBits.ManageMessages });
  assert.match(missing.lastReply ?? "", /BanMembers/);
  assert.doesNotMatch(missing.lastReply ?? "", /ManageMessages/);

  const ok = await h.command("ban", {
    appPermissions: PermissionFlagsBits.BanMembers | PermissionFlagsBits.ManageMessages,
  });
  assert.equal(ok.lastReply, "banned");
  await h.dispose();
});

test("middleware wraps commands, context menus and components in onion order and can short-circuit", async () => {
  const trace: string[] = [];
  const plugin = definePlugin({
    name: "mw",
    commands: [
      {
        name: "ping",
        description: "Ping",
        async run(ctx) {
          trace.push("handler");
          await ctx.interaction.reply("pong");
        },
      },
      {
        name: "blocked",
        description: "Blocked by middleware",
        async run(ctx) {
          trace.push("should-not-run");
          await ctx.interaction.reply("nope");
        },
      },
    ],
  });

  const h = await createTestHarness({
    plugins: [plugin],
    middleware: [
      async (ctx, next) => {
        trace.push(`m1:before:${ctx.kind}:${ctx.path}`);
        if (ctx.path === "blocked") {
          await ctx.replyPrivately("maintenance");
          return;
        }
        await next();
        trace.push(`m1:after:${ctx.path}`);
      },
      async (ctx, next) => {
        trace.push(`m2:before:${ctx.path}`);
        await next();
        trace.push(`m2:after:${ctx.path}`);
      },
    ],
  });

  assert.equal((await h.command("ping")).lastReply, "pong");
  assert.deepEqual(trace, ["m1:before:command:ping", "m2:before:ping", "handler", "m2:after:ping", "m1:after:ping"]);

  trace.length = 0;
  assert.equal((await h.command("blocked")).lastReply, "maintenance");
  assert.deepEqual(trace, ["m1:before:command:blocked"]);

  assert.throws(
    () => createFramework({ branding: { name: "B" }, store: new MemoryConfigStore(), plugins: [], middleware: ["bad" as never] }),
    DefinitionError,
  );
  await h.dispose();
});

test("JsonFileConfigStore persists across instances, copies values, and handles concurrent writes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mpm3-json-store-"));
  const file = join(dir, "nested", "config.json");
  try {
    const store1 = new JsonFileConfigStore(file);
    assert.equal(await store1.load(TEST_IDS.guild, "greet"), null);

    await Promise.all([
      store1.save(TEST_IDS.guild, "greet", { greeting: "Hello" }),
      store1.save(TEST_IDS.guild, "mod", { warnLimit: 3 }),
    ]);

    const store2 = new JsonFileConfigStore(file);
    const loaded = await store2.load(TEST_IDS.guild, "greet");
    assert.deepEqual(loaded, { greeting: "Hello" });
    assert.deepEqual(await store2.load(TEST_IDS.guild, "mod"), { warnLimit: 3 });

    // Mutating the loaded object does not mutate stored state.
    (loaded as Record<string, unknown>).greeting = "Mutated";
    assert.deepEqual(await store2.load(TEST_IDS.guild, "greet"), { greeting: "Hello" });

    assert.equal(await store2.remove(TEST_IDS.guild, "greet"), 1);
    assert.equal(await store2.load(TEST_IDS.guild, "greet"), null);
    assert.equal(await store2.remove(TEST_IDS.guild), 1);
    assert.equal(await store2.load(TEST_IDS.guild, "mod"), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("diffCommands reports added, removed, changed and unchanged commands and context menus", () => {
  const prev = [
    { name: "ping", description: "Old ping", type: 1 },
    { name: "help", description: "Help", type: 1 },
    { name: "Old Menu", type: ApplicationCommandType.User },
  ];
  const next = [
    { name: "ping", description: "New ping", type: 1 },
    { name: "status", description: "Status", type: 1 },
    { name: "User Info", type: ApplicationCommandType.User },
  ];
  assert.deepEqual(diffCommands(prev, next), {
    added: ["status", "user:User Info"],
    removed: ["help", "user:Old Menu"],
    changed: ["ping"],
    unchanged: [],
  });
});

test("typed inter-plugin event bus delivers payloads, follows disable/unload, and isolates errors", async () => {
  const POINTS = defineEventKey<{ readonly userId: string; readonly delta: number }>("points:changed");
  const received: string[] = [];
  const errors: string[] = [];

  const producer = definePlugin({
    name: "producer",
    commands: [
      {
        name: "award",
        description: "Award points",
        async run(ctx) {
          const delivered = await ctx.emitEvent(POINTS, { userId: ctx.userId, delta: 25 });
          await ctx.interaction.reply(`delivered:${delivered}`);
        },
      },
    ],
  });

  const listener = definePlugin({
    name: "listener",
    onLoad(ctx) {
      ctx.onEvent(POINTS, (p) => {
        received.push(`${p.userId}:+${p.delta}`);
      });
    },
  });

  const buggy = definePlugin({
    name: "buggy",
    onLoad(ctx) {
      ctx.onEvent(POINTS, () => {
        throw new Error("boom");
      });
    },
    onError(_ctx, _err, info) {
      errors.push(info.where);
    },
  });

  const h = await createTestHarness({ plugins: [producer, listener, buggy] });
  const hostSeen: number[] = [];
  const offHost = h.framework.onEvent(POINTS, (p) => {
    hostSeen.push(p.delta);
  });

  const res = await h.command("award");
  assert.equal(res.lastReply, "delivered:3");
  assert.deepEqual(received, [`${TEST_IDS.user}:+25`]);
  assert.deepEqual(hostSeen, [25]);
  assert.deepEqual(errors, ["eventBus points:changed"]);

  // Disabling listener pauses its subscriptions.
  await h.framework.disablePlugin("listener");
  assert.equal(await h.framework.emitEvent(POINTS, { userId: TEST_IDS.user, delta: 5 }), 2);
  assert.deepEqual(received, [`${TEST_IDS.user}:+25`]);

  // Re-enabling resumes them; unsubscribing host removes host listener.
  offHost();
  await h.framework.enablePlugin("listener");
  assert.equal(await h.framework.emitEvent(POINTS, { userId: TEST_IDS.user, delta: 10 }), 2);
  assert.deepEqual(received, [`${TEST_IDS.user}:+25`, `${TEST_IDS.user}:+10`]);

  await h.dispose();
  assert.equal(await h.framework.emitEvent(POINTS, { userId: TEST_IDS.user, delta: 1 }), 0);
});

test("command and context menu localizations flow into registration payloads and syncCommands skips unchanged", async () => {
  const plugin = definePlugin({
    name: "i18n",
    commands: [
      {
        name: "hello",
        description: "Say hello",
        nameLocalizations: { [Locale.SpanishES]: "hola" },
        descriptionLocalizations: { [Locale.SpanishES]: "Decir hola" },
        async run(ctx) {
          await ctx.interaction.reply("hi");
        },
      },
    ],
    contextMenus: [
      {
        name: "Greet",
        kind: "user",
        nameLocalizations: { [Locale.French]: "Saluer" },
        async run(ctx) {
          await ctx.interaction.reply("hi");
        },
      },
    ],
  });

  const h = await createTestHarness({ plugins: [plugin] });
  const all = h.framework.allCommandPayloads();
  assert.deepEqual(all[0]?.name_localizations, { [Locale.SpanishES]: "hola" });
  assert.deepEqual((all[0] as { description_localizations?: unknown }).description_localizations, { [Locale.SpanishES]: "Decir hola" });
  assert.deepEqual(all[1]?.name_localizations, { [Locale.French]: "Saluer" });

  let puts = 0;
  const rest = {
    put: async () => {
      puts += 1;
    },
  };
  const first = await syncCommands(rest, TEST_IDS.bot, all, { scope: "global" });
  assert.equal(first.registered, true);
  assert.equal(first.count, 2);
  assert.equal(puts, 1);

  const second = await syncCommands(rest, TEST_IDS.bot, all, { scope: "global" }, { previousHash: first.hash });
  assert.equal(second.registered, false);
  assert.equal(puts, 1);

  const forced = await syncCommands(rest, TEST_IDS.bot, all, { scope: "global" }, { previousHash: first.hash, force: true });
  assert.equal(forced.registered, true);
  assert.equal(puts, 2);
  await h.dispose();
});

test("framework.metrics() tracks runs, errors and latency, and formatMetrics formats a summary", async () => {
  const plugin = definePlugin({
    name: "stats",
    commands: [
      {
        name: "ok",
        description: "Succeeds",
        async run(ctx) {
          await ctx.interaction.reply("ok");
        },
      },
      {
        name: "fail",
        description: "Fails",
        async run() {
          throw new Error("expected");
        },
      },
    ],
  });

  const h = await createTestHarness({ plugins: [plugin] });
  await h.command("ok");
  await h.command("ok");
  await h.command("fail");

  const snap = h.framework.metrics();
  assert.equal(snap.totalRuns, 3);
  assert.equal(snap.totalErrors, 1);
  assert.equal(snap.handlers[0]?.path, "ok");
  assert.equal(snap.handlers[0]?.runs, 2);
  assert.equal(snap.handlers[0]?.errors, 0);
  const text = formatMetrics(snap);
  assert.match(text, /3 runs, 1 error/);
  assert.match(text, /\[command\] stats\/ok/);

  h.framework.resetMetrics();
  assert.equal(h.framework.metrics().totalRuns, 0);
  await h.dispose();
});

test("confirmButtons, paginateItems and paginationButtons build valid Discord components", () => {
  const confirm = confirmButtons("app:p:yes:v1", "app:p:no:v1", { confirmLabel: "Delete", confirmStyle: ButtonStyle.Danger });
  assert.equal(confirm.components.length, 2);
  assert.equal((confirm.components[0]?.toJSON() as { label?: string }).label, "Delete");

  const page = paginateItems(["a", "b", "c", "d", "e"], 1, 2);
  assert.deepEqual(page, { page: 1, totalPages: 3, totalItems: 5, hasPrev: true, hasNext: true, items: ["c", "d"] });

  const firstRow = paginationButtons("prev", "next", 0, 3, { pageIndicatorCustomId: "ind" });
  assert.equal(firstRow.components.length, 3);
  assert.equal(firstRow.components[0]?.toJSON().disabled, true);
  assert.equal((firstRow.components[1]?.toJSON() as { label?: string }).label, "1 / 3");
  assert.equal(firstRow.components[2]?.toJSON().disabled, false);

  const lastRow = paginationButtons("prev", "next", 2, 3);
  assert.equal(lastRow.components.length, 2);
  assert.equal(lastRow.components[0]?.toJSON().disabled, false);
  assert.equal(lastRow.components[1]?.toJSON().disabled, true);
});
