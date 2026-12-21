import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { PostgresConfigStore, ensurePostgresSchema, type PostgresClient, type PostgresQueryResult } from "../src/storage/postgres";
import { RedisConfigStore, type RedisHashClient } from "../src/storage/redis";
import { SqliteConfigStore, type SqliteDatabase } from "../src/storage/sqlite";
import { GUILD } from "./fakes";

const OTHER_GUILD = "987654321098765432";

function loadSqlite(): { DatabaseSync: new (path: string) => unknown } {
  // Loaded through require so the tests type-check without node:sqlite types.
  const requireHere = createRequire(__filename);
  return requireHere("node:sqlite") as { DatabaseSync: new (path: string) => unknown };
}

test("SQLite store creates its table and round-trips config per guild and plugin", async () => {
  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(":memory:") as SqliteDatabase;
  const store = new SqliteConfigStore(db);
  assert.equal(await store.load(GUILD, "info"), null);
  const values = { enabled: true, nested: { a: 1 } };
  await store.save(GUILD, "info", values);
  values.nested.a = 2;
  assert.deepEqual(await store.load(GUILD, "info"), { enabled: true, nested: { a: 1 } });
  await store.save(GUILD, "info", { enabled: false });
  assert.deepEqual(await store.load(GUILD, "info"), { enabled: false });
  await store.save(OTHER_GUILD, "info", { enabled: true });
  await store.save(GUILD, "shop", { limit: 5 });
  assert.equal(await store.remove(GUILD, "info"), 1);
  assert.equal(await store.load(GUILD, "info"), null);
  assert.deepEqual(await store.load(GUILD, "shop"), { limit: 5 });
  assert.equal(await store.remove(GUILD), 1);
  assert.deepEqual(await store.load(OTHER_GUILD, "info"), { enabled: true });
});

test("SQLite store supports a custom table and refuses bad identifiers and ids", async () => {
  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(":memory:") as SqliteDatabase;
  const store = new SqliteConfigStore(db, { table: "custom_config" });
  await store.save(GUILD, "info", { ok: 1 });
  assert.deepEqual(await store.load(GUILD, "info"), { ok: 1 });
  assert.throws(() => new SqliteConfigStore(db, { table: "x; DROP TABLE custom_config" }), /plain SQL identifier/);
  assert.throws(() => new SqliteConfigStore(db, { table: "" }), /plain SQL identifier/);
  await assert.rejects(store.load("abc", "info"), /Invalid guild id/);
  await assert.rejects(store.save(GUILD, "Bad Name", {}), /Invalid plugin key/);
  await assert.rejects(store.save(GUILD, "info", { big: BigInt(1) }), /JSON-serializable/);
});

test("SQLite store treats a corrupt or non-object row as unset", async () => {
  const { DatabaseSync } = loadSqlite();
  const db = new DatabaseSync(":memory:") as SqliteDatabase;
  const store = new SqliteConfigStore(db);
  db.prepare("INSERT INTO mythical_config (guild_id, plugin, config, updated_at) VALUES (?, ?, ?, ?)").run(GUILD, "bad", "{not json", 1);
  db.prepare("INSERT INTO mythical_config (guild_id, plugin, config, updated_at) VALUES (?, ?, ?, ?)").run(GUILD, "list", "[1,2]", 1);
  assert.equal(await store.load(GUILD, "bad"), null);
  assert.equal(await store.load(GUILD, "list"), null);
});

function fakeRedis(): RedisHashClient & { hashes: Map<string, Map<string, string>>; calls: string[] } {
  const hashes = new Map<string, Map<string, string>>();
  const calls: string[] = [];
  const hashFor = (key: string, create: boolean): Map<string, string> | undefined => {
    let hash = hashes.get(key);
    if (!hash && create) {
      hash = new Map();
      hashes.set(key, hash);
    }
    return hash;
  };
  return {
    hashes,
    calls,
    hGet(key, field) {
      calls.push(`hGet ${key} ${field}`);
      return Promise.resolve(hashes.get(key)?.get(field) ?? null);
    },
    hSet(key, field, value) {
      calls.push(`hSet ${key} ${field}`);
      hashFor(key, true)!.set(field, value);
      return Promise.resolve(1);
    },
    hDel(key, field) {
      calls.push(`hDel ${key} ${field}`);
      return Promise.resolve(hashes.get(key)?.delete(field) ? 1 : 0);
    },
    hLen(key) {
      calls.push(`hLen ${key}`);
      return Promise.resolve(hashes.get(key)?.size ?? 0);
    },
    del(key) {
      calls.push(`del ${key}`);
      return Promise.resolve(hashes.delete(key) ? 1 : 0);
    },
  };
}

test("Redis store keeps one hash per guild and removes one field or the whole hash", async () => {
  const client = fakeRedis();
  const store = new RedisConfigStore(client, { prefix: "bot" });
  assert.equal(await store.load(GUILD, "info"), null);
  const values = { enabled: true, nested: { a: 1 } };
  await store.save(GUILD, "info", values);
  values.nested.a = 2;
  await store.save(GUILD, "shop", { limit: 5 });
  assert.deepEqual(await store.load(GUILD, "info"), { enabled: true, nested: { a: 1 } });
  assert.equal(client.hashes.get(`bot:${GUILD}`)?.size, 2);
  assert.equal(await store.remove(GUILD, "info"), 1);
  assert.equal(await store.remove(GUILD, "info"), 0);
  assert.equal(await store.remove(GUILD), 1);
  assert.equal(await store.remove(GUILD), 0);
  assert.equal(client.hashes.has(`bot:${GUILD}`), false);
  assert.ok(client.calls.includes(`hSet bot:${GUILD} info`));
});

test("Redis store uses the default prefix and refuses bad prefixes and ids", async () => {
  const client = fakeRedis();
  const store = new RedisConfigStore(client);
  await store.save(GUILD, "info", { ok: 1 });
  assert.ok(client.hashes.has(`mythical:${GUILD}`));
  assert.throws(() => new RedisConfigStore(client, { prefix: "" }), /prefix/);
  assert.throws(() => new RedisConfigStore(client, { prefix: "has space" }), /prefix/);
  await assert.rejects(store.load("abc", "info"), /Invalid guild id/);
  await assert.rejects(store.save(GUILD, "Bad Name", {}), /Invalid plugin key/);
  await assert.rejects(store.save(GUILD, "info", { big: BigInt(1) }), /JSON-serializable/);
});

function fakePostgres(): PostgresClient & { rows: Map<string, Record<string, unknown>>; calls: string[] } {
  const rows = new Map<string, Record<string, unknown>>();
  const calls: string[] = [];
  const keyOf = (guildId: unknown, plugin: unknown): string => `${String(guildId)}:${String(plugin)}`;
  return {
    rows,
    calls,
    query(text, params = []) {
      calls.push(text.trim().split(/\s+/).slice(0, 3).join(" "));
      const result = (value: PostgresQueryResult): PromiseLike<PostgresQueryResult> => Promise.resolve(value);
      if (text.startsWith("CREATE TABLE")) return result({ rows: [] });
      if (text.startsWith("SELECT config")) {
        const row = rows.get(keyOf(params[0], params[1]));
        return result({ rows: row ? [row] : [] });
      }
      if (text.startsWith("INSERT INTO")) {
        rows.set(keyOf(params[0], params[1]), { config: { decoded: params[2] } });
        return result({ rows: [] });
      }
      if (text.startsWith("DELETE FROM")) {
        let count = 0;
        for (const [key, row] of rows) {
          const [guildId, plugin] = key.split(":");
          if (guildId === String(params[0]) && (params.length === 1 || plugin === String(params[1]))) {
            rows.delete(key);
            count += 1;
            void row;
          }
        }
        return result({ rows: [], rowCount: count });
      }
      return Promise.reject(new Error(`unexpected SQL: ${text}`));
    },
  };
}

/** A thin pg-like fake whose rows come back as JSONB objects, as pg returns them. */
function pgLikeClient(): PostgresClient & { table: Map<string, unknown>; sql: string[] } {
  const table = new Map<string, unknown>();
  const sql: string[] = [];
  return {
    table,
    sql,
    query(text, params = []) {
      sql.push(text);
      const keyOf = (guildId: unknown, plugin: unknown): string => `${String(guildId)}:${String(plugin)}`;
      if (text.startsWith("CREATE TABLE")) return Promise.resolve({ rows: [] });
      if (text.startsWith("SELECT config")) {
        const has = table.has(keyOf(params[0], params[1]));
        return Promise.resolve({ rows: has ? [{ config: table.get(keyOf(params[0], params[1])) }] : [] });
      }
      if (text.startsWith("INSERT INTO")) {
        table.set(keyOf(params[0], params[1]), JSON.parse(String(params[2])) as unknown);
        return Promise.resolve({ rows: [] });
      }
      if (text.startsWith("DELETE FROM")) {
        let count = 0;
        for (const key of [...table.keys()]) {
          const [guildId, plugin] = key.split(":");
          if (guildId === String(params[0]) && (params.length === 1 || plugin === String(params[1]))) {
            table.delete(key);
            count += 1;
          }
        }
        return Promise.resolve({ rows: [], rowCount: count });
      }
      return Promise.reject(new Error(`unexpected SQL: ${text}`));
    },
  };
}

test("Postgres store saves JSONB, loads copies and removes one plugin or a guild", async () => {
  const client = pgLikeClient();
  await ensurePostgresSchema(client);
  assert.ok(client.sql[0]?.startsWith("CREATE TABLE IF NOT EXISTS mythical_config"));
  const store = new PostgresConfigStore(client);
  assert.equal(await store.load(GUILD, "info"), null);
  const values = { enabled: true, nested: { a: 1 } };
  await store.save(GUILD, "info", values);
  values.nested.a = 2;
  await store.save(GUILD, "shop", { limit: 5 });
  await store.save(OTHER_GUILD, "info", { enabled: true });
  assert.deepEqual(await store.load(GUILD, "info"), { enabled: true, nested: { a: 1 } });
  assert.ok(client.sql.some((text) => text.includes("$3::jsonb") && text.includes("ON CONFLICT (guild_id, plugin)")));
  assert.equal(await store.remove(GUILD, "info"), 1);
  assert.equal(await store.remove(GUILD, "info"), 0);
  assert.equal(await store.remove(GUILD), 1);
  assert.deepEqual(await store.load(OTHER_GUILD, "info"), { enabled: true });
});

test("Postgres store handles corrupt rows, plain-object values and identifier checks", async () => {
  const client = fakePostgres();
  const store = new PostgresConfigStore(client, { table: "bot_config" });
  assert.equal(await store.load(GUILD, "info"), null);
  client.rows.set(`${GUILD}:info`, { config: JSON.stringify({ a: 1 }) });
  assert.deepEqual(await store.load(GUILD, "info"), { a: 1 });
  client.rows.set(`${GUILD}:list`, { config: [1, 2] });
  assert.equal(await store.load(GUILD, "list"), null);
  await assert.rejects(store.save(GUILD, "info", { big: BigInt(1) }), /JSON-serializable/);
  await assert.rejects(ensurePostgresSchema(client, { table: "t; DROP TABLE x" }), /plain SQL identifier/);
  assert.throws(() => new PostgresConfigStore(client, { table: "1bad" }), /plain SQL identifier/);
  await assert.rejects(store.load("abc", "info"), /Invalid guild id/);
  await assert.rejects(store.save(GUILD, "Bad Name", {}), /Invalid plugin key/);
});
