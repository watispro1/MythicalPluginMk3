import { test } from "node:test";
import assert from "node:assert/strict";
import { definePlugin, type CooldownStore } from "../src";
import { RedisCooldownStore, type RedisCooldownClient } from "../src/storage/redis";
import { createTestHarness } from "../src/testing";

function fakeRedisCooldownClient(withKeys = true): {
  client: RedisCooldownClient;
  store: Map<string, { expiresAt: number }>;
  now: { value: number };
} {
  const store = new Map<string, { expiresAt: number }>();
  const now = { value: 1_000_000 };
  const isLive = (key: string): boolean => {
    const entry = store.get(key);
    if (!entry) return false;
    if (entry.expiresAt <= now.value) {
      store.delete(key);
      return false;
    }
    return true;
  };
  const client: RedisCooldownClient = {
    async set(key, _value, _px, ttlMs) {
      if (isLive(key)) return null;
      store.set(key, { expiresAt: now.value + ttlMs });
      return "OK";
    },
    async pttl(key) {
      if (!isLive(key)) return -2;
      return Math.max(0, store.get(key)!.expiresAt - now.value);
    },
    async del(...keys) {
      let n = 0;
      for (const k of keys) if (store.delete(k)) n++;
      return n;
    },
    ...(withKeys
      ? {
          async keys(pattern: string) {
            const prefix = pattern.endsWith("*") ? pattern.slice(0, -1) : pattern;
            return [...store.keys()].filter((k) => k.startsWith(prefix));
          },
        }
      : {}),
  };
  return { client, store, now };
}

test("custom async CooldownStore enforces command cooldowns, releases on throw, and powers await ctx.useCooldown()", async () => {
  const reserved = new Map<string, number>();
  const customStore: CooldownStore = {
    async reserve(key, ms, now = Date.now()) {
      const until = reserved.get(key);
      if (until !== undefined && now < until) return Math.max(1, Math.ceil((until - now) / 1000));
      reserved.set(key, now + ms);
      return null;
    },
    async release(key) {
      reserved.delete(key);
    },
    async remaining(key, now = Date.now()) {
      const until = reserved.get(key);
      return until === undefined ? 0 : Math.max(0, until - now);
    },
    async clear(prefix) {
      let n = 0;
      for (const k of [...reserved.keys()]) {
        if (!prefix || k.startsWith(prefix)) {
          reserved.delete(k);
          n++;
        }
      }
      return n;
    },
  };

  let shouldFail = false;
  const plugin = definePlugin({
    name: "cd",
    commands: [
      {
        name: "ping",
        description: "Ping",
        cooldown: 5000,
        async run(ctx) {
          if (shouldFail) throw new Error("oops");
          const wait = await ctx.useCooldown("inner", 10_000);
          await ctx.replyPrivately(wait === null ? "ok" : `inner:${wait}`);
        },
      },
    ],
  });

  const h = await createTestHarness({ plugins: [plugin], cooldownStore: customStore });
  const r1 = await h.command("ping");
  assert.equal(r1.lastReply, "ok");
  assert.ok(reserved.size >= 2, "expected custom CooldownStore to hold both command and inner cooldowns");

  // Second call blocked by command cooldown
  const r2 = await h.command("ping");
  assert.match(r2.lastReply ?? "", /wait 5s/i);

  // Advance past command cooldown (5s), still inside inner cooldown (10s)
  await h.advance(5_001);
  const r3 = await h.command("ping");
  assert.equal(r3.lastReply, "inner:5");

  // Throwing releases the command cooldown slot
  await h.advance(5_001);
  shouldFail = true;
  const r4 = await h.command("ping");
  assert.ok(r4.error instanceof Error);
  shouldFail = false;
  const r5 = await h.command("ping");
  assert.equal(r5.lastReply, "ok");
  await h.dispose();
});

test("RedisCooldownStore reserves atomically with PX NX, reports remaining seconds via pttl, releases, and clears", async () => {
  const { client, now } = fakeRedisCooldownClient(true);
  const store = new RedisCooldownStore(client, { prefix: "cd" });

  assert.equal(await store.reserve("ping:user:1", 4500), null);
  assert.equal(await store.reserve("ping:user:1", 4500), 5);
  assert.equal(await store.remaining("ping:user:1"), 4500);

  now.value += 2000;
  assert.equal(await store.reserve("ping:user:1", 4500), 3);

  await store.release("ping:user:1");
  assert.equal(await store.reserve("ping:user:1", 4500), null);

  await store.reserve("other:user:1", 4500);
  assert.equal(await store.clear("ping:"), 1);
  assert.equal(await store.remaining("ping:user:1"), 0);
  assert.ok((await store.remaining("other:user:1")) > 0);
});

test("RedisCooldownStore.clear() returns 0 cleanly when client.keys is omitted (including during unloadPlugin)", async () => {
  const { client } = fakeRedisCooldownClient(false);
  const store = new RedisCooldownStore(client);
  assert.equal(await store.reserve("p#k", 5000), null);
  assert.equal(await store.clear("p#"), 0);

  const p = definePlugin({
    name: "temp",
    commands: [{ name: "hi", description: "Hi", async run(ctx) { await ctx.replyPrivately("hi"); } }],
  });
  const h = await createTestHarness({ plugins: [p], cooldownStore: store });
  await h.framework.unloadPlugin("temp");
  await h.dispose();
});
