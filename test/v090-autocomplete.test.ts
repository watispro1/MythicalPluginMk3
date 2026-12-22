import { test } from "node:test";
import assert from "node:assert/strict";
import { definePlugin, defineServiceKey, field, validatePlugin } from "../src";
import { createTestHarness } from "../src/testing";

const DATA_SERVICE = defineServiceKey<{ items: string[] }>("data");

test("command autocomplete receives full AutocompleteContext with services, log, branding, premium, commandPath", async () => {
  const dataPlugin = definePlugin({
    name: "data",
    provides: () => ({ items: ["alpha", "beta"] }),
  });

  let seenPath = "";
  let seenGuild: string | null = "";
  let seenUser = "";
  let seenBrand = "";

  const searchPlugin = definePlugin({
    name: "search",
    dependsOn: ["data"],
    config: { prefix: field.string("item:") },
    commands: [
      {
        name: "find",
        description: "Find item",
        async run(ctx) {
          await ctx.replyPrivately("ok");
        },
        async autocomplete(ctx) {
          seenPath = ctx.commandPath;
          seenGuild = ctx.guildId;
          seenUser = ctx.userId;
          seenBrand = ctx.branding.name;
          ctx.log.info("autocompleting");
          const svc = ctx.requireService(DATA_SERVICE);
          const focused = ctx.interaction.options.getFocused();
          const choices = svc.items
            .filter((i) => i.startsWith(focused))
            .map((i) => ({ name: `${ctx.config.prefix}${i}`, value: i }));
          await ctx.interaction.respond(choices);
        },
      },
    ],
  });

  const h = await createTestHarness({ plugins: [dataPlugin, searchPlugin] });
  const choices = await h.autocomplete("find", "a", { guildId: "111111111111111111", userId: "222222222222222222" });
  assert.deepEqual(choices, [{ name: "item:alpha", value: "alpha" }]);
  assert.equal(seenPath, "find");
  assert.equal(seenGuild, "111111111111111111");
  assert.equal(seenUser, "222222222222222222");
  assert.equal(seenBrand, "Test Bot");
  assert.ok(h.logs.some((l) => l.message.includes("autocompleting")));
  await h.dispose();
});

test("subcommand autocomplete overrides command-level autocomplete and falls back when omitted", async () => {
  const plugin = definePlugin({
    name: "notes",
    commands: [
      {
        name: "note",
        description: "Manage notes",
        async autocomplete(ctx) {
          await ctx.interaction.respond([{ name: `fallback:${ctx.commandPath}`, value: "fb" }]);
        },
        subcommands: [
          {
            name: "read",
            description: "Read note",
            async run(ctx) {
              await ctx.replyPrivately("read");
            },
            async autocomplete(ctx) {
              await ctx.interaction.respond([{ name: `sub:${ctx.commandPath}`, value: "sub" }]);
            },
          },
          {
            name: "delete",
            description: "Delete note",
            async run(ctx) {
              await ctx.replyPrivately("delete");
            },
          },
        ],
      },
    ],
  });

  const h = await createTestHarness({ plugins: [plugin] });
  assert.deepEqual(await h.autocomplete("note", "", { subcommand: "read" }), [{ name: "sub:note read", value: "sub" }]);
  assert.deepEqual(await h.autocomplete("note", "", { subcommand: "delete" }), [{ name: "fallback:note delete", value: "fb" }]);
  await h.dispose();
});

test("autocomplete errors invoke plugin.onError and record autocomplete metrics", async () => {
  const reported: string[] = [];
  const plugin = definePlugin({
    name: "broken",
    commands: [
      {
        name: "boom",
        description: "Boom",
        async run(ctx) {
          await ctx.replyPrivately("ok");
        },
        async autocomplete() {
          throw new Error("autocomplete boom");
        },
      },
    ],
    onError(_ctx, _err, info) {
      reported.push(info.where);
    },
  });

  const h = await createTestHarness({ plugins: [plugin] });
  await assert.rejects(() => h.autocomplete("boom", "x"), /autocomplete boom/);
  assert.deepEqual(reported, ["autocomplete /boom"]);
  const m = h.framework.metrics();
  const entry = m.handlers.find((e) => e.kind === "autocomplete" && e.path === "boom");
  assert.ok(entry);
  assert.equal(entry.runs, 1);
  assert.equal(entry.errors, 1);
  await h.dispose();
});

test("validatePlugin rejects non-function subcommand.autocomplete", () => {
  const bad = definePlugin({
    name: "bad-auto",
    commands: [
      {
        name: "cmd",
        description: "Cmd",
        subcommands: [
          {
            name: "sub",
            description: "Sub",
            run: async () => undefined,
            autocomplete: "nope" as unknown as never,
          },
        ],
      },
    ],
  });
  const issues = validatePlugin(bad);
  assert.ok(issues.some((i) => i.message.includes("autocomplete must be a function")));
});
