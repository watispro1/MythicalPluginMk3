import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { Client } from "discord.js";
import {
  ERROR_CODES,
  MemoryConfigStore,
  attachGuildLifecycle,
  channelChoices,
  createConcurrencyLimiter,
  createFramework,
  createScheduler,
  createTokenBucket,
  defineCommand,
  defineModal,
  definePlugin,
  filterChoices,
  isPrimaryShard,
  memberChoices,
  migrateConfig,
  pagedSelectMenu,
  readModalFields,
  roleChoices,
  shardInfo,
  type ScheduledJobRecord,
  type SchedulerStore,
} from "../src";

function mockClient(): Client {
  return new EventEmitter() as unknown as Client;
}

test("scheduler: one-shot, cancel, and store restore", async () => {
  const saved = new Map<string, ScheduledJobRecord>();
  const store: SchedulerStore = {
    async list() { return [...saved.values()]; },
    async save(r) { saved.set(r.id, r); },
    async remove(id) { saved.delete(id); },
  };
  const s = createScheduler({ store });
  let ran = 0;
  await s.scheduleOnce("job-1", 10, () => { ran++; });
  assert.equal(s.list().length, 1);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(ran, 1);
  assert.equal(saved.size, 0);

  await s.scheduleInterval("job-2", 50, () => { ran++; });
  assert.equal(await s.cancel("job-2"), true);
  assert.equal(s.list().length, 0);

  saved.set("restored", { id: "restored", kind: "once", runAt: Date.now() + 5, payload: { ok: true } });
  let payloadSeen: unknown = null;
  const restoredCount = await s.restore(() => (p) => { payloadSeen = p; });
  assert.equal(restoredCount, 1);
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(payloadSeen, { ok: true });
  s.stopAll();
});

test("guild lifecycle: guildCreate and guildDelete hooks + cache invalidation", async () => {
  const p = definePlugin({ name: "notes" });
  const fw = createFramework({ branding: { name: "Test" }, store: new MemoryConfigStore(), plugins: [p] });
  const client = mockClient();
  let joined = "";
  let left = "";
  const detach = attachGuildLifecycle(client, fw, {
    onGuildJoin: (g) => { joined = g.id; },
    onGuildLeave: (g) => { left = g.id; },
  });
  client.emit("guildCreate", { id: "100000000000000001" } as never);
  client.emit("guildDelete", { id: "100000000000000001" } as never);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(joined, "100000000000000001");
  assert.equal(left, "100000000000000001");
  detach();
});

test("ergonomics: defineModal validates fields and pagedSelectMenu slices 25-item pages", async () => {
  const modal = defineModal({
    name: "appeal_modal",
    version: 1,
    fields: [{ id: "reason", required: true, minLength: 3, maxLength: 50 }],
    async run() {},
  });
  assert.equal(modal.name, "appeal_modal");

  const good = readModalFields({ fields: { getTextInputValue: () => "  Valid reason  " } } as never, [{ id: "reason", required: true, minLength: 3 }]);
  assert.equal(good.ok, true);
  if (good.ok) assert.equal(good.values.reason, "Valid reason");

  const bad = readModalFields({ fields: { getTextInputValue: () => "hi" } } as never, [{ id: "reason", required: true, minLength: 5 }]);
  assert.equal(bad.ok, false);

  const items = Array.from({ length: 30 }, (_, i) => ({ label: `Item ${i + 1}`, value: `v${i + 1}` }));
  const p0 = pagedSelectMenu(items, 0);
  const p1 = pagedSelectMenu(items, 1);
  assert.equal(p0.totalPages, 2);
  assert.equal(p0.options.length, 25);
  assert.equal(p1.options.length, 5);
  assert.equal(p1.options[0]?.value, "v26");
});

test("rate limit: concurrency limiter and token bucket", async () => {
  const limiter = createConcurrencyLimiter(2);
  let activePeak = 0;
  await Promise.all(
    Array.from({ length: 5 }, () =>
      limiter.run(async () => {
        activePeak = Math.max(activePeak, limiter.active);
        await new Promise((r) => setTimeout(r, 10));
      }),
    ),
  );
  assert.ok(activePeak <= 2);

  let clock = 0;
  const bucket = createTokenBucket({ capacity: 2, refillPerSecond: 1, now: () => clock });
  assert.equal(bucket.take(), true);
  assert.equal(bucket.take(), true);
  assert.equal(bucket.take(), false);
  clock += 1000;
  assert.equal(bucket.available(), 1);
  assert.equal(bucket.take(), true);
});

test("autocomplete helpers, config migration, sharding, diagnostics, and categories", async () => {
  assert.deepEqual(
    filterChoices([{ name: "Alpha", value: "a" }, { name: "Beta", value: "b" }], "be").map((c) => c.value),
    ["b"],
  );
  assert.equal(memberChoices([{ id: "1", displayName: "Alice" }], "ali").length, 1);
  assert.equal(roleChoices([{ id: "1", name: "@everyone" }, { id: "2", name: "Mod" }], "mod").length, 1);
  assert.equal(channelChoices([{ id: "1", name: "general" }], "gen").length, 1);

  const migrated = migrateConfig({
    currentVersion: 2,
    values: { prefix: "!" },
    migrations: {
      1: (v) => ({ ...v, enabled: true }),
      2: (v) => ({ ...v, mode: "strict" }),
    },
  });
  assert.equal(migrated.migrated, true);
  assert.equal(migrated.fromVersion, 0);
  assert.equal(migrated.values._schemaVersion, 2);
  assert.equal(migrated.values.mode, "strict");

  const client = mockClient();
  assert.deepEqual(shardInfo(client), { sharded: false, shardIds: [0], count: 1, primary: true });
  assert.equal(isPrimaryShard(client), true);

  assert.equal(ERROR_CODES.unknownCommand, "unknown_command");
  const mod = definePlugin({
    name: "mod",
    meta: { category: "moderation" },
    commands: [
      defineCommand({ name: "ban", description: "Ban a member", async run() {} }),
    ],
    onLoad() { throw new Error("boom"); },
  });
  const fw = createFramework({ branding: { name: "Test" }, store: new MemoryConfigStore(), plugins: [mod] });
  await assert.rejects(() => fw.load());
  const diag = fw.diagnostics();
  assert.equal(diag.plugins.length, 1);
  assert.equal(diag.recentLifecycleFailures.length, 1);
  assert.equal(diag.recentLifecycleFailures[0]?.plugin, "mod");
  assert.equal(fw.commandsByCategory().moderation?.length, 1);
});
