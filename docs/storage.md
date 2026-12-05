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

When several processes share a database, call
`framework.config.invalidate(guildId)` after another process changes a guild's
config, or lower the TTL. A read still in flight when you invalidate can't put
its older value back in the cache. `onConfigChange` only runs in the process
that saved the change.

## Writing your own adapter

Anything that implements the three `ConfigStore` calls works: SQLite,
Postgres, Redis, a JSON file. Call `assertStoreKey(guildId, plugin)` at the top
of each method so bad ids never reach your database, and copy values in and
out so callers can't mutate what is stored. `test/storage.test.ts` shows the
behaviour the framework expects.
