# Storage

Back to the [README](../README.md).

## Built-in store adapters

All of these implement `ConfigStore`. Each one takes an injected client and
bundles no driver, so the package keeps zero runtime dependencies and you use
the driver you already have:

| Store | Import | Client |
| --- | --- | --- |
| `MemoryConfigStore` | `mythicalpluginmk3` | none |
| `JsonFileConfigStore` | `mythicalpluginmk3` | none, writes a JSON file |
| `MongoConfigStore` | `mythicalpluginmk3` | collection with `findOne`, `updateOne`, `deleteMany` |
| `SqliteConfigStore` | `mythicalpluginmk3/storage/sqlite` | better-sqlite3 or node:sqlite database |
| `RedisConfigStore` | `mythicalpluginmk3/storage/redis` | hash client (`hGet`, `hSet`, `hDel`, `hLen`, `del`) |
| `PostgresConfigStore` | `mythicalpluginmk3/storage/postgres` | `pg` Pool or Client (`query`) |

## SQLite

`SqliteConfigStore` keeps one row per guild and plugin in a table (default
`mythical_config`, created when the store is built). It works with
[better-sqlite3](https://www.npmjs.com/package/better-sqlite3) and with Node's
built-in `node:sqlite` (`DatabaseSync`):

```ts
import { SqliteConfigStore } from "mythicalpluginmk3/storage/sqlite";
import Database from "better-sqlite3";

const db = new Database("bot.db");
const store = new SqliteConfigStore(db);
// or a custom table: new SqliteConfigStore(db, { table: "bot_config" })
```

```ts
import { DatabaseSync } from "node:sqlite";
import { SqliteConfigStore } from "mythicalpluginmk3/storage/sqlite";

const store = new SqliteConfigStore(new DatabaseSync("bot.db"));
```

The table name must be a plain identifier (letters, digits and `_`). Values are
stored as JSON text.

## Redis

`RedisConfigStore` keeps one hash per guild: key `<prefix>:<guildId>` (prefix
default `mythical`), field `<plugin>`, value JSON. `ioredis` fits the client
shape as is:

```ts
import Redis from "ioredis";
import { RedisConfigStore } from "mythicalpluginmk3/storage/redis";

const store = new RedisConfigStore(new Redis(process.env.REDIS_URL!), { prefix: "mybot" });
```

With node-redis v4, wrap `hSet` so it calls node-redis's object form:
`hSet(key, { [field]: value })`. The other calls (`hGet`, `hDel`, `hLen`,
`del`) already match. Removing a whole guild reads `hLen` and then deletes the
hash.

## PostgreSQL

`PostgresConfigStore` keeps one row per guild and plugin, with values in a
`JSONB` column. Create the table (default `mythical_config`) once at start-up
with `ensurePostgresSchema`, passing the same client:

```ts
import { Pool } from "pg";
import { PostgresConfigStore, ensurePostgresSchema } from "mythicalpluginmk3/storage/postgres";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
await ensurePostgresSchema(pool);
const store = new PostgresConfigStore(pool);
```

Both `ensurePostgresSchema` and the store refuse table names that are not
plain identifiers, because the name becomes part of the SQL text. Guild ids and
plugin keys are always sent as query parameters.

## MongoDB with Mongoose

`MongoConfigStore` keeps one document per guild and plugin,
`{ guildId, plugin, values, updatedAt }`, unique on `{ guildId, plugin }`. It
takes a small collection interface rather than a driver, so wrap a Mongoose
model and make `findOne` return a plain object:

```ts
const store = new MongoConfigStore({
  findOne: (filter) => Model.findOne(filter).select("values").lean<{ values?: unknown }>().exec(),
  updateOne: (filter, update, options) => Model.updateOne(filter, update, options).exec(),
  deleteMany: (filter) => Model.deleteMany(filter).exec(),
});
```

Permission overrides and per-server plugin switches are stored in the same
collection under the reserved keys `_permissions` and `_plugins`. Plugin names
can't start with `_`, so they never clash with a plugin's config.

## Caching and several processes

Reads are cached for `configCacheTtlMs` (60 seconds by default). Concurrent
reads of one key share a single store call, and a write clears the key at
once. Writes and resets for one guild run one after another, so a reset can't
be undone by a save that was already on its way.

The cache holds up to 10,000 guild/plugin entries. When it is full, expired
entries go first, then the least recently read ones, so busy guilds stay
cached. `framework.diagnostics().configCacheSize` reports how many are held.

When several processes share a database, call
`framework.config.invalidate(guildId)` after another process changes a guild's
config, or lower the TTL. A read still in flight when you invalidate can't put
its older value back in the cache. `onConfigChange` only runs in the process
that saved the change.

## Exporting and deleting a guild's data (0.4.0)

`framework.exportGuildData(guildId)` collects everything the framework stored
for a guild, as saved (not merged with defaults):

```ts
const data = await framework.exportGuildData(guildId);
// {
//   guildId, exportedAt: "2026-12-09T12:00:00.000Z",
//   framework: { name: "mythicalpluginmk3", version: "0.4.0" },
//   plugins: { greet: { greeting: "Hi" } },   // plugins that never saved are left out
//   permissions: { roles: {...}, ... } | null,
//   pluginSwitches: { disabled: [...] } | null,
// }
```

Use it to answer a server owner's data request, or to keep a backup before
deleting. `framework.config.reset(guildId)` deletes it all. To do that
automatically when the bot is removed from a server:

```ts
attachGuildLifecycle(client, framework, { purgeOnLeave: true });
```

The purge is off by default, because a server that adds the bot back then
starts from the defaults. Whether or not it is on, leaving a guild clears all
of its cached entries (plugin config, `_permissions` and `_plugins`).
discord.js emits `guildUnavailable`, not `guildDelete`, during a Discord
outage, so an outage never purges anything.

## Versioned config

Stamp stored config with a schema version and upgrade it step by step with
`migrateConfig`. Each step must return an object. Config written by a newer
build of the bot (after a rollback, say) is returned untouched with
`fromNewerVersion: true`, so it is never stamped with an older version:

```ts
const result = migrateConfig({ currentVersion: 2, values: stored, migrations: { 1: up1, 2: up2 } });
if (result.fromNewerVersion) log.warn("Config is from a newer bot version; leaving it alone.");
else if (result.migrated) await save(result.values);
```

## Writing your own adapter

Anything that implements the three `ConfigStore` calls works. The built-in
SQLite, Redis and Postgres stores are small examples to copy. Call
`assertStoreKey(guildId, plugin)` at the top of each method so bad ids never
reach your database, copy values in and out so callers can't mutate what is
stored, and never put guild ids, plugin keys or values into SQL or key text.
`test/storage.test.ts` shows the behaviour the framework expects.

## MongoDB subpath & distributed Redis cooldowns (0.9.0+)

Starting in `0.9.0`, `MongoConfigStore` lives at `mythicalpluginmk3/storage/mongo`
alongside `sqlite`, `redis`, and `postgres`:

```ts
import { MongoConfigStore } from "mythicalpluginmk3/storage/mongo";
```

For multi-process or sharded bots, pass `RedisCooldownStore` from
`mythicalpluginmk3/storage/redis` as `cooldownStore` to `createFramework()`:

```ts
import Redis from "ioredis";
import { createFramework } from "mythicalpluginmk3";
import { RedisConfigStore, RedisCooldownStore } from "mythicalpluginmk3/storage/redis";

const redis = new Redis(process.env.REDIS_URL!);
const framework = createFramework({
  branding: { name: "MyBot" },
  store: new RedisConfigStore(redis),
  cooldownStore: new RedisCooldownStore(redis),
  plugins: [...],
});
```
