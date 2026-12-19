import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApplicationCommandOptionType, ApplicationCommandType, PermissionFlagsBits } from "discord.js";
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
  definePlugin,
  defineServiceKey,
  diffCommands,
  registerCommands,
} from "../src";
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
        async autocomplete(interaction) {
          await interaction.respond([{ name: "general", value: "general" }]);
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
