# Storage

Back to the [README](../README.md).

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

Anything that implements the three `ConfigStore` calls works: SQLite,
Postgres, Redis, a JSON file. Call `assertStoreKey(guildId, plugin)` at the top
of each method so bad ids never reach your database, and copy values in and
out so callers can't mutate what is stored. `test/storage.test.ts` shows the
behaviour the framework expects.
