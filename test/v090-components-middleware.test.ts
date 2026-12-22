import { test } from "node:test";
import assert from "node:assert/strict";
import { PermissionsBitField } from "discord.js";
import {
  defineButton,
  definePlugin,
  defineSelectMenu,
  defineServiceKey,
  field,
  validatePlugin,
} from "../src";
import { createTestHarness } from "../src/testing";

test("defineButton narrows interaction to ButtonInteraction and guards against wrong interaction kind", async () => {
  const cfg = { label: field.string("Pressed") };
  const btn = defineButton<typeof cfg>({
    name: "ok",
    version: 1,
    async run(ctx) {
      // Type-level check: customId exists on ButtonInteraction
      await ctx.interaction.reply(`${ctx.config.label}:${ctx.interaction.customId}`);
    },
  });
  const plugin = definePlugin({ name: "ui", config: cfg, components: [btn] });
  const h = await createTestHarness({ plugins: [plugin] });

  const id = h.framework.customId("ui", "ok");
  const okRes = await h.press(id);
  assert.equal(okRes.error, undefined);
  assert.equal(okRes.lastReply, `Pressed:${id}`);

  // Select menu hitting a button handler must not crash and must reply staleComponent
  const wrongRes = await h.select(id, ["a"]);
  assert.equal(wrongRes.error, undefined);
  assert.match(wrongRes.lastReply ?? "", /older version|no longer works/i);
  assert.ok(h.logs.some((l) => l.level === "warn"));
  await h.dispose();
});

test("defineButton kind mismatch uses custom messages.staleComponent() and does not consume cooldown", async () => {
  const btn = defineButton({
    name: "cd-btn",
    version: 1,
    cooldown: 60_000,
    async run(ctx) {
      await ctx.replyPrivately("button-ran");
    },
  });
  const plugin = definePlugin({ name: "ui", components: [btn] });
  const h = await createTestHarness({
    plugins: [plugin],
    messages: { staleComponent: () => "CUSTOM_STALE_MSG" },
  });
  const id = h.framework.customId("ui", "cd-btn");

  const wrong = await h.select(id, ["x"]);
  assert.equal(wrong.lastReply, "CUSTOM_STALE_MSG");

  // Cooldown must not have been consumed by the mismatched select interaction
  const ok = await h.press(id);
  assert.equal(ok.lastReply, "button-ran");
  await h.dispose();
});

test("defineSelectMenu narrows interaction to AnySelectMenuInteraction and guards against wrong interaction kind", async () => {
  const menu = defineSelectMenu({
    name: "pick",
    version: 1,
    async run(ctx) {
      await ctx.interaction.reply(`picked:${ctx.interaction.values.join(",")}`);
    },
  });
  const plugin = definePlugin({ name: "ui", components: [menu] });
  const h = await createTestHarness({ plugins: [plugin] });

  const id = h.framework.customId("ui", "pick");
  const okRes = await h.select(id, ["x", "y"]);
  assert.equal(okRes.error, undefined);
  assert.equal(okRes.lastReply, "picked:x,y");

  const wrongRes = await h.press(id);
  assert.equal(wrongRes.error, undefined);
  assert.match(wrongRes.lastReply ?? "", /older version|no longer works/i);
  assert.ok(h.logs.some((l) => l.level === "warn"));
  await h.dispose();
});

test("component guildOnly and botPermissions gates are enforced", async () => {
  const btn = defineButton({
    name: "mod-btn",
    version: 1,
    guildOnly: true,
    botPermissions: ["ManageMessages"],
    async run(ctx) {
      await ctx.replyPrivately("ran");
    },
  });
  const plugin = definePlugin({ name: "mod", components: [btn] });
  const h = await createTestHarness({ plugins: [plugin] });
  const id = h.framework.customId("mod", "mod-btn");

  const dm = await h.press(id, { guildId: null });
  assert.match(dm.lastReply ?? "", /only works in a server/i);

  const missingPerm = await h.press(id, { appPermissions: 0n });
  assert.match(missingPerm.lastReply ?? "", /ManageMessages/);

  const ok = await h.press(id, { appPermissions: PermissionsBitField.Flags.ManageMessages });
  assert.equal(ok.lastReply, "ran");
  await h.dispose();
});

test("declarative defer handles true, ephemeral, update, and fallback on slash commands", async () => {
  const plugin = definePlugin({
    name: "def",
    commands: [
      {
        name: "pub",
        description: "Public defer",
        defer: true,
        async run(ctx) {
          assert.equal(ctx.interaction.deferred, true);
          await ctx.interaction.editReply("public-done");
        },
      },
      {
        name: "priv",
        description: "Ephemeral defer",
        defer: "ephemeral",
        async run(ctx) {
          assert.equal(ctx.interaction.deferred, true);
          await ctx.interaction.editReply("priv-done");
        },
      },
      {
        name: "upd-fallback",
        description: "Update fallback on command",
        defer: "update",
        async run(ctx) {
          assert.equal(ctx.interaction.deferred, true);
          await ctx.interaction.editReply("fallback-done");
        },
      },
    ],
    components: [
      defineButton({
        name: "upd",
        version: 1,
        defer: "update",
        async run(ctx) {
          assert.equal(ctx.interaction.deferred, true);
          await ctx.interaction.editReply("updated");
        },
      }),
    ],
  });

  const h = await createTestHarness({ plugins: [plugin] });

  const r1 = await h.command("pub");
  assert.equal(r1.error, undefined);
  assert.equal(r1.replies[0]?.kind, "deferReply");
  assert.equal(r1.replies[0]?.ephemeral, false);

  const r2 = await h.command("priv");
  assert.equal(r2.error, undefined);
  assert.equal(r2.replies[0]?.kind, "deferReply");
  assert.equal(r2.replies[0]?.ephemeral, true);

  const r3 = await h.command("upd-fallback");
  assert.equal(r3.error, undefined);
  assert.equal(r3.replies[0]?.kind, "deferReply");
  assert.equal(r3.replies[0]?.ephemeral, true);

  const r4 = await h.press(h.framework.customId("def", "upd"));
  assert.equal(r4.error, undefined);
  assert.equal(r4.replies[0]?.kind, "deferUpdate");
  await h.dispose();
});

test("MiddlewareContext exposes config, branding, log, service and per-plugin middleware runs in onion order", async () => {
  const SVC = defineServiceKey<{ tag: string }>("svc");
  const order: string[] = [];

  const svcPlugin = definePlugin({ name: "svc", provides: () => ({ tag: "S1" }) });
  const appPlugin = definePlugin({
    name: "app-mw",
    dependsOn: ["svc"],
    config: { mode: field.string("fast") },
    middleware: [
      async (ctx, next) => {
        order.push(`plugin:before:${String(ctx.config["mode"])}:${ctx.requireService(SVC).tag}`);
        ctx.log.debug("in plugin mw");
        await next();
        order.push("plugin:after");
      },
    ],
    commands: [
      {
        name: "go",
        description: "Go",
        async run(ctx) {
          order.push("handler");
          await ctx.replyPrivately("ok");
        },
      },
    ],
  });

  const h = await createTestHarness({
    plugins: [svcPlugin, appPlugin],
    middleware: [
      async (ctx, next) => {
        order.push(`global:before:${ctx.branding.name}`);
        await next();
        order.push("global:after");
      },
    ],
  });

  const res = await h.command("go");
  assert.equal(res.error, undefined);
  assert.deepEqual(order, [
    "global:before:Test Bot",
    "plugin:before:fast:S1",
    "handler",
    "plugin:after",
    "global:after",
  ]);
  await h.dispose();
});

test("validatePlugin rejects invalid defer and invalid plugin middleware", () => {
  const bad = definePlugin({
    name: "bad-mw",
    middleware: ["nope" as unknown as never],
    commands: [
      {
        name: "cmd",
        description: "Cmd",
        defer: "invalid" as unknown as never,
        run: async () => undefined,
      },
    ],
  });
  const issues = validatePlugin(bad);
  assert.ok(issues.some((i) => i.path.includes("defer")));
  assert.ok(issues.some((i) => i.path.includes("middleware")));
});
