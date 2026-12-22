import { test } from "node:test";
import assert from "node:assert/strict";
import { definePlugin, field, FrameworkError } from "../src";
import { createTestHarness } from "../src/testing";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

test("framework.idle() and unload() wait for in-flight slash commands before onUnload", async () => {
  const started = deferred();
  const gate = deferred();
  const order: string[] = [];

  const slow = definePlugin({
    name: "slow",
    commands: [
      {
        name: "work",
        description: "Slow work",
        async run(ctx) {
          order.push("cmd:start");
          started.resolve();
          await gate.promise;
          order.push("cmd:end");
          await ctx.interaction.reply("done");
        },
      },
    ],
    onUnload() {
      order.push("unload");
    },
  });

  const h = await createTestHarness({ plugins: [slow] });
  const cmdPromise = h.command("work");
  await started.promise;

  // Should not be idle while the command is still running.
  assert.equal(await h.framework.idle(20), false);

  const unloadPromise = h.framework.unload();
  // Give unload a tick to prove it waits for the command before calling onUnload.
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(order, ["cmd:start"]);

  gate.resolve();
  const res = await cmdPromise;
  await unloadPromise;
  assert.equal(res.lastReply, "done");
  assert.deepEqual(order, ["cmd:start", "cmd:end", "unload"]);
});

test("framework.reloadPlugin() waits for in-flight component handlers before tearing down", async () => {
  const started = deferred();
  const gate = deferred();
  const order: string[] = [];

  const plugin = definePlugin({
    name: "btn",
    components: [
      {
        name: "go",
        version: 1,
        async run(ctx) {
          order.push("btn:start");
          started.resolve();
          await gate.promise;
          order.push("btn:end");
          await ctx.replyPrivately("clicked");
        },
      },
    ],
    onUnload() {
      order.push("unload");
    },
  });

  const h = await createTestHarness({ plugins: [plugin] });
  const pressPromise = h.press(h.framework.customId("btn", "go"));
  await started.promise;

  const reloadPromise = h.framework.reloadPlugin("btn");
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(order, ["btn:start"]);

  gate.resolve();
  await pressPromise;
  await reloadPromise;
  assert.deepEqual(order, ["btn:start", "btn:end", "unload"]);
  await h.dispose();
});

test("ctx.setConfig() inside a guild command saves config and triggers onConfigChange", async () => {
  const changes: string[][] = [];
  const greet = definePlugin({
    name: "greet",
    config: { greeting: field.string("Hello", { maxLength: 50 }) },
    commands: [
      {
        name: "set-greeting",
        description: "Set greeting",
        async run(ctx) {
          const updated = await ctx.setConfig({ greeting: "Yo" });
          await ctx.replyPrivately(`Saved: ${updated.greeting}`);
        },
      },
      {
        name: "hello",
        description: "Say hello",
        async run(ctx) {
          await ctx.replyPrivately(ctx.config.greeting);
        },
      },
    ],
    onConfigChange(_ctx, change) {
      changes.push([...change.changed]);
    },
  });

  const h = await createTestHarness({ plugins: [greet] });
  const saveRes = await h.command("set-greeting", { guildId: "111111111111111111" });
  assert.equal(saveRes.error, undefined);
  assert.equal(saveRes.lastReply, "Saved: Yo");
  assert.deepEqual(changes, [["greeting"]]);

  const readRes = await h.command("hello", { guildId: "111111111111111111" });
  assert.equal(readRes.lastReply, "Yo");
  await h.dispose();
});

test("ctx.setConfig() in a DM rejects with FrameworkError('guild_only')", async () => {
  const greet = definePlugin({
    name: "greet",
    config: { greeting: field.string("Hello") },
    commands: [
      {
        name: "set-greeting",
        description: "Set greeting",
        async run(ctx) {
          await ctx.setConfig({ greeting: "Nope" });
        },
      },
    ],
  });

  const h = await createTestHarness({ plugins: [greet] });
  const res = await h.command("set-greeting", { guildId: null });
  assert.ok(res.error instanceof FrameworkError);
  assert.equal(res.error.code, "guild_only");
  await h.dispose();
});
