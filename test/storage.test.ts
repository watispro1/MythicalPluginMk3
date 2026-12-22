import { test } from "node:test";
import assert from "node:assert/strict";
import { ConfigService, ConfigValidationError, MemoryConfigStore, field } from "../src";
import { MongoConfigStore, type MongoConfigCollection } from "../src/storage/mongo";
import { GUILD } from "./fakes";

const schema = { enabled: field.boolean(false), limit: field.number(3, { min: 1, max: 9 }) };

test("memory store copies values in and out and removes per plugin or per guild", async () => {
  const store = new MemoryConfigStore();
  const values = { enabled: true, nested: { a: 1 } };
  await store.save(GUILD, "info", values);
  values.nested.a = 2;
  const loaded = await store.load(GUILD, "info");
  assert.deepEqual(loaded, { enabled: true, nested: { a: 1 } });
  await store.save(GUILD, "other", {});
  assert.equal(await store.remove(GUILD, "info"), 1);
  assert.equal(await store.remove(GUILD), 1);
  assert.equal(await store.load(GUILD, "other"), null);
});

test("stores reject ids that could not come from Discord or a plugin", async () => {
  const store = new MemoryConfigStore();
  await assert.rejects(async () => store.load("abc", "info"), /Invalid guild id/);
  await assert.rejects(async () => store.load(GUILD, "Bad Name"), /Invalid plugin key/);
  await assert.rejects(async () => store.load({ $ne: null } as unknown as string, "info"), /Invalid guild id/);
});

function fakeCollection() {
  const docs = new Map<string, { guildId: string; plugin: string; values: unknown }>();
  const calls: string[] = [];
  const collection: MongoConfigCollection = {
    findOne(filter) {
      calls.push(`findOne ${JSON.stringify(filter)}`);
      return Promise.resolve(docs.get(`${filter.guildId}:${filter.plugin}`) ?? null);
    },
    updateOne(filter, update, options) {
      calls.push(`updateOne upsert=${String(options.upsert)}`);
      docs.set(`${filter.guildId}:${filter.plugin}`, { guildId: filter.guildId, plugin: filter.plugin ?? "", values: update.$set.values });
      return Promise.resolve({});
    },
    deleteMany(filter) {
      let n = 0;
      for (const [key, doc] of docs) {
        if (doc.guildId === filter.guildId && (filter.plugin === undefined || doc.plugin === filter.plugin)) {
          docs.delete(key);
          n += 1;
        }
      }
      return Promise.resolve({ deletedCount: n });
    },
  };
  return { collection, calls, docs };
}

test("Mongo store: one upserted document per guild and plugin, plain filters only", async () => {
  const { collection, calls } = fakeCollection();
  const store = new MongoConfigStore(collection);
  assert.equal(await store.load(GUILD, "info"), null);
  await store.save(GUILD, "info", { enabled: true });
  assert.deepEqual(await store.load(GUILD, "info"), { enabled: true });
  assert.ok(calls.includes("updateOne upsert=true"));
  assert.ok(calls[0]?.includes(`"guildId":"${GUILD}"`));
  assert.equal(await store.remove(GUILD), 1);
});

test("Mongo store refuses operator or dotted keys anywhere in the values", async () => {
  const store = new MongoConfigStore(fakeCollection().collection);
  await assert.rejects(store.save(GUILD, "info", { $where: "1" }), /unsafe key/);
  await assert.rejects(store.save(GUILD, "info", { roles: { "a.b": 1 } }), /unsafe key/);
  await assert.rejects(store.save(GUILD, "info", { rules: [{ ok: 1 }, { $gt: "" }] }), /unsafe key "\$gt" in values.rules\[1\]/);
});

test("Mongo store treats a non-object values field as unset", async () => {
  const { collection, docs } = fakeCollection();
  docs.set(`${GUILD}:info`, { guildId: GUILD, plugin: "info", values: "corrupt" });
  assert.equal(await new MongoConfigStore(collection).load(GUILD, "info"), null);
});

test("config service caches reads until the TTL passes and shares concurrent reads", async () => {
  const store = new MemoryConfigStore();
  let now = 1_000;
  const service = new ConfigService(store, { ttlMs: 500, now: () => now });
  const [a, b] = await Promise.all([service.get(GUILD, "info", schema), service.get(GUILD, "info", schema)]);
  assert.equal(store.loads, 1);
  assert.deepEqual(a.values, b.values);
  await service.get(GUILD, "info", schema);
  assert.equal(store.loads, 1);
  now += 501;
  await service.get(GUILD, "info", schema);
  assert.equal(store.loads, 2);
});

test("config service: DMs get defaults without touching the store", async () => {
  const store = new MemoryConfigStore();
  const service = new ConfigService(store);
  assert.deepEqual((await service.get(null, "info", schema)).values, { enabled: false, limit: 3 });
  assert.equal(store.loads, 0);
});

test("set merges, saves and is visible at once; invalid patches save nothing", async () => {
  const store = new MemoryConfigStore();
  const service = new ConfigService(store);
  await service.get(GUILD, "info", schema);
  const next = await service.set(GUILD, "info", schema, { limit: 7 });
  assert.deepEqual(next, { enabled: false, limit: 7 });
  assert.equal((await service.get(GUILD, "info", schema)).values.limit, 7);
  await assert.rejects(service.set(GUILD, "info", schema, { limit: 70, other: 1 }), (err: unknown) => {
    assert.ok(err instanceof ConfigValidationError);
    assert.equal(err.issues.length, 2);
    return true;
  });
  assert.deepEqual(await store.load(GUILD, "info"), { enabled: false, limit: 7 });
});

test("a read that started before a write does not cache the old value", async () => {
  const store = new MemoryConfigStore();
  await store.save(GUILD, "info", { limit: 2 });
  let release: () => void = () => undefined;
  let gate: Promise<void> | null = new Promise<void>((resolve) => (release = resolve));
  const slow = {
    load: async (g: string, p: string) => {
      const value = await store.load(g, p);
      const wait = gate;
      gate = null;
      if (wait) await wait;
      return value;
    },
    save: (g: string, p: string, v: Readonly<Record<string, unknown>>) => store.save(g, p, v),
    remove: (g: string, p?: string) => store.remove(g, p),
  };
  const service = new ConfigService(slow);
  const staleRead = service.get(GUILD, "info", schema);
  await new Promise((r) => setImmediate(r));
  await service.set(GUILD, "info", schema, { limit: 4 });
  release();
  assert.equal((await staleRead).values.limit, 2, "the read already in flight returns what it read");
  assert.equal((await service.get(GUILD, "info", schema)).values.limit, 4, "but it was not cached over the write");
});

test("two updates at once in one process both land", async () => {
  const store = new MemoryConfigStore();
  const service = new ConfigService(store);
  await Promise.all([service.set(GUILD, "info", schema, { enabled: true }), service.set(GUILD, "info", schema, { limit: 8 })]);
  assert.deepEqual(await store.load(GUILD, "info"), { enabled: true, limit: 8 });
  await assert.rejects(service.set(GUILD, "info", schema, { limit: 99 }));
  await service.set(GUILD, "info", schema, { limit: 2 });
  assert.equal((await service.get(GUILD, "info", schema)).values.limit, 2, "a rejected update doesn't block the next one");
});

test("a read that starts while a write is being saved is not cached over the write", async () => {
  const store = new MemoryConfigStore();
  await store.save(GUILD, "info", { limit: 2 });
  let release: () => void = () => undefined;
  const slowSave = {
    load: (g: string, p: string) => store.load(g, p),
    save: async (g: string, p: string, v: Readonly<Record<string, unknown>>) => {
      await new Promise<void>((resolve) => (release = resolve));
      await store.save(g, p, v);
    },
    remove: (g: string, p?: string) => store.remove(g, p),
  };
  const service = new ConfigService(slowSave);
  const write = service.set(GUILD, "info", schema, { limit: 6 });
  await new Promise((r) => setImmediate(r));
  assert.equal((await service.get(GUILD, "info", schema)).values.limit, 2, "the write hasn't landed yet");
  release();
  await write;
  assert.equal((await service.get(GUILD, "info", schema)).values.limit, 6);
});

test("reset removes stored config and clears the cache", async () => {
  const store = new MemoryConfigStore();
  const service = new ConfigService(store);
  await service.set(GUILD, "info", schema, { enabled: true });
  await service.get(GUILD, "info", schema);
  assert.equal(await service.reset(GUILD), 1);
  assert.equal((await service.get(GUILD, "info", schema)).values.enabled, false);
});

test("a reset waits for a save already on its way, so the save can't bring the config back", async () => {
  const store = new MemoryConfigStore();
  let release: () => void = () => undefined;
  const slowSave = {
    load: (g: string, p: string) => store.load(g, p),
    save: async (g: string, p: string, v: Readonly<Record<string, unknown>>) => {
      await new Promise<void>((resolve) => (release = resolve));
      await store.save(g, p, v);
    },
    remove: (g: string, p?: string) => store.remove(g, p),
  };
  const service = new ConfigService(slowSave);
  for (const plugin of ["info", undefined]) {
    const write = service.set(GUILD, "info", schema, { enabled: true });
    await new Promise((r) => setImmediate(r));
    const reset = service.reset(GUILD, plugin);
    release();
    await write;
    assert.equal(await reset, 1, "the reset ran after the save and removed it");
    assert.equal(await store.load(GUILD, "info"), null);
    assert.equal((await service.get(GUILD, "info", schema)).values.enabled, false);
  }
});

test("invalidate detaches a read in flight so it can't cache what it loaded", async () => {
  const store = new MemoryConfigStore();
  await store.save(GUILD, "info", { limit: 2 });
  let release: () => void = () => undefined;
  let gate: Promise<void> | null = new Promise<void>((resolve) => (release = resolve));
  const slow = {
    load: async (g: string, p: string) => {
      const value = await store.load(g, p);
      const wait = gate;
      gate = null;
      if (wait) await wait;
      return value;
    },
    save: (g: string, p: string, v: Readonly<Record<string, unknown>>) => store.save(g, p, v),
    remove: (g: string, p?: string) => store.remove(g, p),
  };
  const service = new ConfigService(slow);
  for (const clear of [() => service.invalidate(GUILD, "info"), () => service.invalidate(GUILD), () => service.invalidate()]) {
    gate = new Promise<void>((resolve) => (release = resolve));
    const before = (await store.load(GUILD, "info"))?.limit as number;
    service.invalidate();
    const staleRead = service.get(GUILD, "info", schema);
    await new Promise((r) => setImmediate(r));
    // Another process changes the stored value, and this one is told to forget its copy.
    await store.save(GUILD, "info", { limit: before + 1 });
    clear();
    assert.equal((await service.get(GUILD, "info", schema)).values.limit, before + 1, "a new read doesn't share the old one");
    release();
    assert.equal((await staleRead).values.limit, before);
    assert.equal((await service.get(GUILD, "info", schema)).values.limit, before + 1, "the old read did not refill the cache");
  }
});

test("store errors reach the caller instead of being swallowed", async () => {
  const broken = { load: () => Promise.reject(new Error("db down")), save: () => Promise.resolve(), remove: () => Promise.resolve(0) };
  await assert.rejects(new ConfigService(broken).get(GUILD, "info", schema), /db down/);
});

test("update returns the previous config, and a patch function sees every earlier queued write", async () => {
  const service = new ConfigService(new MemoryConfigStore());
  const first = await service.update(GUILD, "info", schema, { limit: 4 });
  assert.deepEqual(first.previous, { enabled: false, limit: 3 });
  assert.deepEqual(first.values, { enabled: false, limit: 4 });
  const bump = (current: { readonly limit: number }) => ({ limit: current.limit + 1 });
  await Promise.all([service.update(GUILD, "info", schema, bump), service.update(GUILD, "info", schema, bump)]);
  assert.equal((await service.get(GUILD, "info", schema)).values.limit, 6, "neither increment is lost");
  await assert.rejects(service.update(GUILD, "info", schema, () => ({ limit: 99 })), ConfigValidationError);
  assert.equal((await service.get(GUILD, "info", schema)).values.limit, 6, "a rejected function patch saves nothing");
});
