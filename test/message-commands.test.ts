/** Text (prefix) commands: definition, aliases, argument parsing, gates, middleware, config and validation. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PermissionFlagsBits } from "discord.js";
import {
  DefinitionError,
  MemoryConfigStore,
  createFramework,
  defineApp,
  defineMessageCommand,
  definePlugin,
  field,
  isMessageCommandDefinition,
  parseMessageArgs,
  validatePlugin,
  validateRegistry,
} from "../src";
import { MockClient, mockMessage, createTestHarness } from "../src/testing";
import { pluginsFromModule } from "../src/cli/validate";

test("parseMessageArgs splits words, keeps quotes together and handles escapes", () => {
  assert.deepEqual(parseMessageArgs("  one  two  "), { raw: "one  two", args: ["one", "two"] });
  assert.deepEqual(parseMessageArgs('ban Ada "very rude" now'), { raw: 'ban Ada "very rude" now', args: ["ban", "Ada", "very rude", "now"] });
  assert.deepEqual(parseMessageArgs("say 'hi there'"), { raw: "say 'hi there'", args: ["say", "hi there"] });
  assert.deepEqual(parseMessageArgs('say "a \\"quote\\" and \\\\ slash"'), { raw: 'say "a \\"quote\\" and \\\\ slash"', args: ["say", 'a "quote" and \\ slash'] });
  assert.deepEqual(parseMessageArgs('empty "" end'), { raw: 'empty "" end', args: ["empty", "", "end"] });
  assert.deepEqual(parseMessageArgs('open "unfinished words'), { raw: 'open "unfinished words', args: ["open", "unfinished words"] });
  assert.deepEqual(parseMessageArgs(""), { raw: "", args: [] });
  assert.deepEqual(parseMessageArgs(undefined as unknown as string), { raw: "", args: [] });
});

test("message commands run with config, prefix, aliases and parsed args", async () => {
  const config = { greeting: field.string("Hello") };
  const greet = defineMessageCommand<typeof config>({
    name: "greet",
    aliases: ["hi", "hello"],
    description: "Greet someone",
    usage: "<name> [message]",
    async run(ctx) {
      await ctx.replyPrivately(`${ctx.prefix}${ctx.config.greeting} ${ctx.args[0]}: ${ctx.args[1]} (${ctx.commandName}/${ctx.matchedName}) raw=${ctx.rawArgs}`);
    },
  });
  assert.equal(isMessageCommandDefinition(greet), true);
  assert.equal(isMessageCommandDefinition({ name: "x", run: () => undefined }), false);

  const plugin = definePlugin({ name: "social", config, messageCommands: [greet] });
  const h = await createTestHarness({ plugins: [plugin] });
  try {
    const res = await h.message('!greet Ada "good day"');
    assert.equal(res.handled, true);
    assert.equal(res.lastReply, '!Hello Ada: good day (greet/greet) raw=Ada "good day"');
    const alias = await h.message("!HI Bo");
    assert.equal(alias.lastReply, "!Hello Bo: undefined (greet/HI) raw=Bo");
    const upper = await h.message("!Hello Ada again");
    assert.equal(upper.lastReply, "!Hello Ada: again (greet/Hello) raw=Ada again");

    // The app's config is read per guild, like a plugin's.
    const guildId = "123456789012345678";
    await h.framework.setPluginConfig("social", guildId, { greeting: "Yo" });
    const changed = await h.message("!greet Ada there", { guildId });
    assert.equal(changed.lastReply, "!Yo Ada: there (greet/greet) raw=Ada there");

    // Non-commands, bot authors and other prefixes are left alone.
    assert.equal((await h.message("hello")).handled, false);
    assert.equal((await h.message("!unknown")).handled, false);
    assert.equal((await h.message("!")).handled, false);
    const botMessage = mockMessage("!greet Ada");
    (botMessage.author as { bot: boolean }).bot = true;
    assert.equal(await h.framework.runMessage(botMessage), false);
    assert.equal(botMessage.replies.length, 0);
    assert.equal(h.framework.diagnostics().messageCommandCount, 1);
  } finally {
    await h.dispose();
  }
});

test("message commands use the same level, override, cooldown, premium and bot permission gates", async () => {
  const admin = defineMessageCommand({
    name: "secret",
    level: "moderator",
    cooldown: { ms: 60_000, scope: "user" },
    async run(ctx) {
      await ctx.replyPrivately("shh");
    },
  });
  const premium = defineMessageCommand({
    name: "vip",
    premiumOnly: true,
    botPermissions: [PermissionFlagsBits.ManageMessages],
    async run(ctx) {
      await ctx.replyPrivately("welcome");
    },
  });
  const dmOnly = defineMessageCommand({
    name: "guild",
    guildOnly: true,
    async run(ctx) {
      await ctx.replyPrivately("guild");
    },
  });
  const plugin = definePlugin({ name: "gates", messageCommands: [admin, premium, dmOnly] });
  let isPremium = false;
  const h = await createTestHarness({ plugins: [plugin], premium: { isPremium: async () => isPremium } });
  try {
    const denied = await h.message("!secret");
    assert.match(denied.lastReply ?? "", /moderator/);

    const mod = { permissions: PermissionFlagsBits.ManageMessages };
    const first = await h.message("!secret", mod);
    assert.equal(first.lastReply, "shh");
    const second = await h.message("!secret", mod);
    assert.match(second.lastReply ?? "", /Please wait 60s before using !secret again/);
    await h.advance(61_000);
    assert.equal((await h.message("!secret", mod)).lastReply, "shh");
    await h.advance(61_000);

    // A guild override can raise or lower the level under the key "message <name>".
    const guildId = "123456789012345678";
    await h.framework.setPermissionOverrides(guildId, { commands: { "message secret": 0 } });
    assert.equal((await h.message("!secret", { guildId })).lastReply, "shh");
    // "message" covers every text command in the guild.
    await h.framework.setPermissionOverrides(guildId, { commands: { message: 100, "message secret": 0 } });
    const otherGuild = "123456789012345679";
    await h.framework.setPermissionOverrides(otherGuild, { commands: { message: 100 } });
    assert.match((await h.message("!guild", { guildId: otherGuild })).lastReply ?? "", /admin/);

    assert.match((await h.message("!guild", { guildId: null })).lastReply ?? "", /only works in a server/);

    const vipGuild = "123456789012345680";
    isPremium = false;
    assert.match((await h.message("!vip", { guildId: vipGuild, appPermissions: PermissionFlagsBits.ManageMessages })).lastReply ?? "", /Premium/);
    isPremium = true;
    assert.match((await h.message("!vip", { guildId: vipGuild, appPermissions: 0n })).lastReply ?? "", /I need the following permission/);
    assert.equal((await h.message("!vip", { guildId: vipGuild, appPermissions: PermissionFlagsBits.ManageMessages })).lastReply, "welcome");

    // Plugin switches apply too.
    await h.framework.disablePlugin("gates");
    assert.match((await h.message("!secret", mod)).lastReply ?? "", /turned off/);
    await h.framework.enablePlugin("gates");
    await h.framework.setPluginEnabledIn("gates", guildId, false);
    assert.match((await h.message("!secret", { ...mod, guildId })).lastReply ?? "", /turned off in this server/);
  } finally {
    await h.dispose();
  }
});

test("middleware wraps message commands, and failures get the error reply and onError hook", async () => {
  const seen: string[] = [];
  const errors: string[] = [];
  let errorId = 0;
  const plugin = definePlugin({
    name: "guarded",
    messageCommands: [
      defineMessageCommand({
        name: "ping",
        async run(ctx) {
          seen.push("handler");
          await ctx.replyPrivately("pong");
        },
      }),
      defineMessageCommand({
        name: "boom",
        async run() {
          throw new Error("kaboom");
        },
      }),
    ],
    onError: (_ctx, error, info) => void errors.push(`${info.where}: ${(error as Error).message}`),
  });
  const h = await createTestHarness({
    plugins: [plugin],
    newErrorId: () => `E${++errorId}`,
    middleware: [
      async (ctx, next) => {
        seen.push(`before:${ctx.kind}:${ctx.path}:${ctx.message?.content ?? ""}:${String(ctx.interaction)}`);
        if (ctx.message?.content.includes("skip")) {
          assert.equal(await ctx.replyPrivately("stopped"), true);
          return;
        }
        await next();
        seen.push(`after:${ctx.kind}`);
      },
      async (_ctx, next) => {
        seen.push("inner-before");
        await next();
        seen.push("inner-after");
      },
    ],
  });
  try {
    const ok = await h.message("!ping");
    assert.equal(ok.lastReply, "pong");
    assert.deepEqual(seen, ["before:messageCommand:message ping:!ping:undefined", "inner-before", "handler", "inner-after", "after:messageCommand"]);

    seen.length = 0;
    const stopped = await h.message("!ping skip");
    assert.equal(stopped.lastReply, "stopped");
    assert.deepEqual(seen, ["before:messageCommand:message ping:!ping skip:undefined"]);
    assert.ok(h.framework.metrics().handlers.some((m) => m.kind === "messageCommand" && m.path === "message ping" && m.runs === 2));

    const failed = await h.message("!boom");
    assert.equal(failed.lastReply, "Something went wrong. Error ID: E1");
    assert.deepEqual(errors, ["messageCommand !boom: kaboom"]);
  } finally {
    await h.dispose();
  }
});

test("message commands work in the app, attach({ messages: true }) and mythical validate modules", async () => {
  const config = { word: field.string("pong") };
  const ping = defineMessageCommand<typeof config>({
    name: "ping",
    aliases: ["p"],
    async run(ctx) {
      await ctx.replyPrivately(ctx.config.word);
    },
  });
  const app = defineApp<typeof config>({ config, messageCommands: [ping] });
  const h = await createTestHarness({ app });
  try {
    assert.equal((await h.message("!p")).lastReply, "pong");
    assert.equal(h.framework.registry.messageCommand("ping")?.command.name, "ping");
    assert.equal(h.framework.registry.messageCommand("p"), undefined);
    assert.ok(h.framework.registry.resolveMessageCommand("P"));
  } finally {
    await h.dispose();
  }

  // attach() with messages: true listens on messageCreate.
  const client = new MockClient();
  const fw = createFramework({ branding: { name: "Bot" }, store: new MemoryConfigStore(), app });
  fw.attach(client.asClient(), { messages: true });
  const message = mockMessage("!ping");
  assert.equal(client.listenerCount("messageCreate"), 1);
  client.emit("messageCreate", message);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(message.replies[0]?.content, "pong");
  await fw.unload();
  assert.equal(client.listenerCount("messageCreate"), 0);

  // CLI discovery: an exported message command and an app export become app pieces.
  const loaded = pluginsFromModule({ ping });
  assert.equal(loaded.app.length, 1);
  assert.equal(loaded.app[0]?.messageCommands?.[0]?.name, "ping");
  const fromConfig = pluginsFromModule({ plugins: [], messageCommands: [ping] });
  assert.equal(fromConfig.app[0]?.messageCommands?.length, 1);
});

test("a list of prefixes works and the longest match wins", async () => {
  const echo = defineMessageCommand({
    name: "echo",
    async run(ctx) {
      await ctx.replyPrivately(`${ctx.prefix}|${ctx.rawArgs}`);
    },
  });
  const h = await createTestHarness({ app: { messageCommands: [echo] }, prefix: ["!", "!!", "?"] });
  try {
    assert.equal((await h.message("!echo one")).lastReply, "!|one");
    assert.equal((await h.message("!!echo two")).lastReply, "!!|two");
    assert.equal((await h.message("?echo three")).lastReply, "?|three");
    assert.equal((await h.message("! echo")).handled, false);
    assert.equal((await h.message("echo")).handled, false);
  } finally {
    await h.dispose();
  }
});

test("options and definitions reject bad prefixes, names, aliases and duplicates", () => {
  const base = { branding: { name: "B" }, store: new MemoryConfigStore() };
  for (const prefix of ["", "a b", null as never, [""], ["!", "!"], [1] as never, "x".repeat(17)]) {
    assert.throws(() => createFramework({ ...base, prefix }), DefinitionError, `prefix ${JSON.stringify(prefix)}`);
  }
  // A list of prefixes is allowed and the longest match wins.
  const ok = createFramework({ ...base, prefix: ["!", "!!"] });
  assert.deepEqual(ok.options.prefixes, ["!", "!!"]);

  const bad = defineMessageCommand({
    name: "Bad Name",
    aliases: ["ok", "ok", "Bad"],
    description: "",
    usage: "x".repeat(101),
    guildOnly: "yes" as never,
    run: "nope" as never,
  });
  const issues = validatePlugin(definePlugin({ name: "bad", messageCommands: [bad] }));
  const text = issues.map((i) => `${i.path}: ${i.message}`).join("\n");
  assert.match(text, /messageCommand Bad Name: name must be/);
  assert.match(text, /description must be/);
  assert.match(text, /usage: must be/);
  assert.match(text, /run must be a function/);
  assert.match(text, /guildOnly must be true or false/);
  assert.match(text, /alias "ok" is the command name or listed twice/);
  assert.match(text, /each alias must be/);

  const two = definePlugin({
    name: "two",
    messageCommands: [
      defineMessageCommand({ name: "one", aliases: ["o"], run: async () => undefined }),
      defineMessageCommand({ name: "other", aliases: ["o"], run: async () => undefined }),
    ],
  });
  assert.ok(validatePlugin(two).some((i) => i.message.includes('name or alias "o" is used twice')));

  const a = definePlugin({ name: "a", messageCommands: [defineMessageCommand({ name: "ping", aliases: ["p"], run: async () => undefined })] });
  const b = definePlugin({ name: "b", messageCommands: [defineMessageCommand({ name: "pong", aliases: ["p"], run: async () => undefined })] });
  const conflict = validateRegistry([a, b]);
  assert.ok(conflict.some((i) => i.message.includes('alias "p" is defined by both plugin a and plugin b')));
  assert.throws(() => createFramework({ ...base, plugins: [a, b] }), DefinitionError);

  // The same name may be both a slash command and a text command.
  const both = definePlugin({
    name: "both",
    commands: [{ name: "ping", description: "Ping", run: async () => undefined }],
    messageCommands: [defineMessageCommand({ name: "ping", run: async () => undefined })],
  });
  assert.deepEqual(validatePlugin(both), []);
  assert.deepEqual(validateRegistry([both]), []);
});
