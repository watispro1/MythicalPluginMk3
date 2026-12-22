/** 0.7.0 test harness additions: virtual clock, sessions, and payload snapshots. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { DefinitionError, createFramework, definePlugin, MemoryConfigStore } from "../src";
import { createScheduler } from "../src/scheduler";
import { TEST_IDS, createTestClock, createTestHarness, customIdInReply, snapshotPayloads } from "../src/testing";
import type { FrameworkLogger } from "../src";

test("the harness clock drives cooldowns and guild data timestamps", async () => {
  const start = 1_700_000_000_000;
  const slow = definePlugin({
    name: "slow",
    commands: [
      {
        name: "slow",
        description: "A command with a cooldown",
        cooldown: 5000,
        async run(ctx) {
          await ctx.interaction.reply("ran");
        },
      },
    ],
  });
  const h = await createTestHarness({ plugins: [slow], clock: createTestClock(start) });
  try {
    assert.equal(h.now(), start);
    assert.equal((await h.command("slow")).lastReply, "ran");
    const blocked = await h.command("slow");
    assert.match(blocked.lastReply ?? "", /Please wait 5s/);

    await h.advance(4999);
    assert.equal(h.now(), start + 4999);
    assert.match((await h.command("slow")).lastReply ?? "", /Please wait 1s/);

    await h.advance(1);
    assert.equal((await h.command("slow")).lastReply, "ran");
    const data = await h.framework.exportGuildData(TEST_IDS.guild);
    assert.equal(data.exportedAt, new Date(start + 5000).toISOString());
  } finally {
    await h.dispose();
  }
});

test("a scheduler uses the test clock and its timers", async () => {
  const clock = createTestClock(1000);
  const scheduler = createScheduler({ now: clock.now, timers: clock });
  const once: string[] = [];
  let ticks = 0;
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  await scheduler.scheduleOnce("once", 1000, () => void once.push("fired"));
  await scheduler.scheduleInterval("every", 300, () => void (ticks += 1));

  clock.advance(299);
  await flush();
  assert.deepEqual(once, []);
  assert.equal(ticks, 0);

  clock.advance(1);
  await flush();
  assert.equal(ticks, 1);

  clock.advance(700);
  await flush();
  assert.deepEqual(once, ["fired"]);
  assert.equal(ticks, 3);
  assert.equal(scheduler.has("once"), false);

  await scheduler.cancel("every");
  clock.advance(1000);
  await flush();
  assert.equal(ticks, 3);
  assert.equal(scheduler.size, 0);
  scheduler.stopAll();
  assert.equal(clock.pending, 0);
});

test("createTestClock rejects bad input and stops runaway timers", () => {
  assert.throws(() => createTestClock(Number.NaN), /finite/);
  const clock = createTestClock();
  assert.throws(() => clock.advance(-1), /0 or more/);
  let runs = 0;
  const arm = (): void => {
    runs += 1;
    clock.setTimeout(arm, 0);
  };
  clock.setTimeout(arm, 0);
  assert.throws(() => clock.advance(0), /more than 10000 timers/);
  assert.ok(runs <= 10_000);
});

test("framework now option is validated with the other options", () => {
  assert.throws(
    () =>
      createFramework({
        branding: { name: "Bot" },
        store: new MemoryConfigStore(),
        plugins: [],
        now: 123 as unknown as () => number,
      }),
    (error: unknown) => error instanceof DefinitionError && error.issues.some((i) => i.path === "now"),
  );
});

test("a session shares member defaults and can press a button from the last reply", async () => {
  const confirm = definePlugin({
    name: "confirm",
    commands: [
      {
        name: "confirm",
        description: "Ask a question",
        async run(ctx) {
          const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(ctx.customId("yes")).setLabel("Yes").setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId(ctx.customId("no")).setLabel("No").setStyle(ButtonStyle.Secondary),
          );
          await ctx.interaction.reply({ content: "Proceed?", components: [row] });
        },
      },
    ],
    components: [
      {
        name: "yes",
        version: 1,
        async run(ctx) {
          await ctx.interaction.reply(`yes:${ctx.userId}:${ctx.guildId ?? "dm"}`);
        },
      },
      {
        name: "no",
        version: 1,
        async run(ctx) {
          await ctx.interaction.reply(`no:${ctx.userId}:${ctx.guildId ?? "dm"}`);
        },
      },
    ],
  });
  const h = await createTestHarness({ plugins: [confirm] });
  try {
    const session = h.session({ userId: TEST_IDS.otherUser, guildId: TEST_IDS.guild });
    const first = await session.command("confirm");
    assert.equal(first.lastReply, "Proceed?");
    assert.equal(session.last, first);

    const pressed = await session.pressFromReply({ label: "No" });
    assert.equal(pressed.lastReply, `no:${TEST_IDS.otherUser}:${TEST_IDS.guild}`);
    assert.equal(pressed.interaction.user.id, TEST_IDS.otherUser);
    assert.equal(session.last, pressed);

    assert.throws(() => customIdInReply(first, { label: "Maybe" }), /No matching component/);
    const fresh = h.session();
    await assert.rejects(() => fresh.pressFromReply(), /needs an earlier session interaction/);

    // The session did not change the default member of the harness itself.
    assert.equal((await h.command("confirm")).interaction.user.id, TEST_IDS.user);
  } finally {
    await h.dispose();
  }
});

test("a custom logger passed to the harness still records h.logs", async () => {
  const seen: string[] = [];
  const custom: FrameworkLogger = {
    debug: () => undefined,
    info: (message) => void seen.push(`info:${message}`),
    warn: () => undefined,
    error: () => undefined,
  };
  const noisy = definePlugin({
    name: "noisy",
    onLoad(ctx) {
      ctx.log.info("loaded");
    },
  });
  const h = await createTestHarness({ plugins: [noisy], logger: custom });
  try {
    assert.ok(seen.includes("info:[noisy] loaded"));
    assert.ok(h.logs.some((line) => line.level === "info" && line.message === "[noisy] loaded"));
  } finally {
    await h.dispose();
  }
});

test("payload snapshots are sorted, key-stable and detached", async () => {
  const plugin = definePlugin({
    name: "kit",
    commands: [
      { name: "zeta", description: "Zeta command", async run(ctx) { await ctx.interaction.reply("z"); } },
      { name: "alpha", description: "Alpha command", async run(ctx) { await ctx.interaction.reply("a"); } },
    ],
    contextMenus: [{ name: "Inspect User", kind: "user", async run(ctx) { await ctx.interaction.reply("i"); } }],
  });
  const h = await createTestHarness({ plugins: [plugin] });
  try {
    const a = h.payloads();
    assert.deepEqual((a.commands as { name: string }[]).map((c) => c.name), ["alpha", "zeta"]);
    assert.deepEqual((a.contextMenus as { name: string }[]).map((c) => c.name), ["Inspect User"]);
    (a.commands as { name: string }[])[0]!.name = "changed";
    assert.equal((h.payloads().commands as { name: string }[])[0]!.name, "alpha");
  } finally {
    await h.dispose();
  }

  const one = snapshotPayloads([
    { name: "b", type: 1, description: "B", options: [{ name: "x", description: "X", type: 3 }] },
    { name: "a", type: 1, description: "A" },
  ]);
  const two = snapshotPayloads([
    { description: "A", type: 1, name: "a" },
    { options: [{ type: 3, description: "X", name: "x" }], description: "B", name: "b", type: 1 },
  ]);
  assert.deepEqual(one, two);
  assert.equal(JSON.stringify(one), JSON.stringify(two));
  assert.deepEqual((one as { name: string }[]).map((c) => c.name), ["a", "b"]);
});
