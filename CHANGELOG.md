# Changelog

Notable changes to MythicalPluginMk3, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[semver](https://semver.org). Before 1.0.0 a minor release may change the API;
the changelog says when it does.

## 0.4.1 (2026-12-10)

Published to npm; exports map; install docs.

### Changed
- Published to npm as `mythicalpluginmk3`: `npm install mythicalpluginmk3 discord.js`.
  Installing from a git tag still works.
- `package.json` has an `exports` map (`.` and `./package.json`) and
  `sideEffects: false`. The code and API are unchanged from 0.4.0.
- The README, the docs site and the example bot install from npm.

## 0.4.0 (2026-12-09)

A hardening release: edge-case fixes across the 0.3.0 helpers and the core,
plus a few small additions. Nothing from 0.3.0 was removed; the changes in
behaviour are listed under Changed and Fixed.

### Added
- `field.nullable(inner, def = null)`: a config field that is the inner
  field's value or `null`.
- `framework.exportGuildData(guildId)` (also exported as `exportGuildData`):
  every plugin's stored config, the permission overrides and the plugin
  switches of a guild, as saved. `framework.config.stored(guildId, plugin)`
  reads one stored entry.
- `attachGuildLifecycle(..., { purgeOnLeave: true })` deletes a guild's
  stored data when the bot is removed. Off by default.
- Scheduler: `has(id)`, `get(id)`, `size`, the `allowOverlap` option (default
  `true`; `false` skips a recurring tick while the last run is going) and an
  injectable `now` clock. `MAX_TIMER_DELAY_MS` is exported.
- `tokenBucket.msUntil(n)`, `limiter.pending`, `CooldownTracker.remaining(key)`
  and `CooldownTracker.clear(prefix?)`.
- `commandPayloadHash(payloads)`: a stable, order-independent sha256 of the
  command payloads, for skipping registration when nothing changed.
- `MAX_SLASH_COMMANDS` (100) and `truncateText(text, max)` are exported.
- Diagnostics report `enabledPlugins`, `componentCount`, `configCacheSize`
  and `activeCooldowns`.
- `ERROR_CODES` lists every code the framework throws (`dependency_failed`,
  `cannot_disable`, `already_attached`, `invalid_custom_id`,
  `custom_id_too_long`, `too_many_commands`). `FrameworkError` takes a
  `cause` and has `toJSON()`; `LifecycleError` sets `cause` to the first failure.
- `registry.allComponents()`.

### Changed
- `registerCommands` throws `too_many_commands` for more than 100 slash
  commands in one scope, and a `TypeError` for an application or guild id
  that isn't a Discord id, before calling Discord.
- `migrateConfig` returns config stamped with a newer version untouched, with
  the new `fromNewerVersion: true`, instead of stamping it with the older
  version. A migration step that doesn't return an object throws, and so
  does a `currentVersion` that isn't a whole number.
- Leaving a guild clears all of its cache entries, including
  `_permissions` and `_plugins`, not only plugin config.
- The config cache evicts expired entries first, then the least recently used.
- `createFramework` checks more options up front (`onError`, `newErrorId`,
  `configCacheTtlMs`, `onConfigReadError`, `levelRules`, `premium`,
  `messages`), and a `messages` entry set to `undefined` keeps its default.
- Config fields with `min` above `max`, or limits that aren't numbers, throw
  when the schema is built.
- Plugin validation reports non-function `options` and `autocomplete`, a
  non-boolean `guildOnly`, and a version listed twice in `accepts`.
- Error ids are drawn from `crypto.randomBytes` with an alphabet that has no
  I, L, O or U.
- `framework.autocomplete()` looks the command up once.

### Fixed
- `safeReply` (and so `replyPrivately` and the framework's error reply) sent
  `editReply` after a component's `deferUpdate()`, overwriting the message the
  button was on. It now sends an ephemeral follow-up.
- An `onError` hook that threw (or rejected) stopped the member from getting
  the error reply. It is now logged and the reply is sent.
- A `pattern` or `keyPattern` with the `g` or `y` flag made the same value
  pass and fail in turns. The flags are dropped.
- Scheduler: delays over about 24.8 days fired at once (Node's `setTimeout`
  limit); they are now split. A one-shot handler that rescheduled its own id
  had the new record removed from the store. Two schedules of one id racing
  a slow store save could leave two timers. NaN or non-number delays and
  intervals fired at once; they now throw. Malformed stored records are
  skipped on `restore()` with a warning.
- `createConcurrencyLimiter(NaN)` blocked every call forever; it throws now.
  `createTokenBucket` rejects a non-finite capacity, NaN refill and
  non-positive token counts.
- `readModalFields` reported length errors for an optional field left empty.
  `defineModal` answers a non-modal interaction instead of throwing.
- Autocomplete and select-menu text cut at 100 characters could split an
  emoji, which Discord rejects. `memberChoices` keeps the member id when a
  long name is cut. Empty choices are dropped.
- `pagedSelectMenu` and `filterChoices` handled NaN page sizes and limits
  badly.

## 0.3.0 (2026-12-07)

Practical additions for real-world bots while keeping the core lightweight and unopinionated. Nothing from 0.2.0 was removed.

### Added
- Built-in pluggable scheduler (`createScheduler`, `Scheduler`) supporting one-shot and recurring jobs with optional `SchedulerStore` persistence and restore.
- Guild lifecycle helpers (`attachGuildLifecycle`) for `guildCreate` and `guildDelete` with automatic per-guild config cache invalidation.
- Interaction ergonomics: `defineModal`, `readModalFields`, `pagedSelectMenu`, and `replyAndFollowUp`.
- Rate-limit and concurrency primitives: `createConcurrencyLimiter` and `createTokenBucket`.
- Diagnostics and structured errors: `ERROR_CODES`, `framework.diagnostics()`, recent lifecycle failure tracking, and `framework.commandsByCategory()`.
- Autocomplete helpers (`filterChoices`, `memberChoices`, `roleChoices`, `channelChoices`), config schema migrations (`migrateConfig`), and sharding awareness (`shardInfo`, `isPrimaryShard`).
- New example bots (`examples/moderation-bot`, `examples/utility-scheduler-bot`) and GitHub Pages documentation.

## 0.2.0 (2026-12-02)

Plugins can now depend on each other and be switched off at runtime, bot-wide
or per server. Nothing from 0.1.0 was removed; the changes in behaviour are
listed under Changed.

### Added
- `dependsOn` on a plugin. The registry orders plugins so dependencies come
  first, and reports unknown dependencies, self-dependencies and cycles (with
  the cycle spelled out) in the startup `DefinitionError`. `registry.dependencies()`
  and `registry.dependents()` answer who needs whom, and `orderPlugins` is
  exported for hosts that want the order themselves.
- `onLoad` and `onReady` skip a plugin whose dependency failed in the same
  stage and list it in the `LifecycleError` as skipped (code
  `dependency_failed`), instead of running it against a half-started
  dependency.
- `framework.disablePlugin(name)` and `enablePlugin(name)` turn a plugin off
  and on without a restart. Its event listeners come off and go back on, its
  commands and components answer with the new `pluginDisabled` message, and
  the new `onDisable` / `onEnable` hooks run. Turning off a plugin that an
  enabled plugin depends on is refused, and so is turning one on while its
  dependency is off. `isPluginEnabled(name)` reads the state, and the
  `disabledPlugins` option starts plugins off.
- Per-server switches: `setPluginEnabledIn(plugin, guildId, enabled)`,
  `pluginEnabledIn(plugin, guildId)` and `disabledPluginsIn(guildId)`, stored
  under the reserved `_plugins` key next to the permission overrides. A plugin
  with `canDisable: false` stays on everywhere. Commands, components and
  autocomplete respect the switch; event handlers can check
  `ctx.enabledIn(guildId)`.
- `onConfigChange(ctx, { guildId, values, previous, changed })`, called after
  this framework saves a config change that actually changed something.
  Errors in it are logged; the save stands.
- `overrideConfig` option: a hook that adjusts a guild's config as plugins see
  it, without saving, for example to cap a limit for servers without Premium.
  What it returns is checked against the schema; keys that don't fit are
  dropped and listed in `configIssues`.
- `reservedCommands` option: command names the host bot registers itself. A
  plugin that uses one fails at startup with a message naming the plugin and
  the host.
- `ctx.useCooldown(key, ms)` on every context, for cooldowns a plugin keeps
  itself (one XP grant per user per minute, say). Keys are kept apart per
  plugin.
- `ConfigService.update()`, which returns the previous config with the saved
  one and accepts a function of the current config that runs in the guild's
  write queue.

### Changed
- `onUnload` now runs in reverse dependency order (dependents first). With no
  `dependsOn` this is the reverse of the plugin list, where 0.1.0 used the list
  order.
- Duplicate errors name both sides: `/ping is defined by both plugin one and
  plugin two`, and a repeated plugin name gives the two positions in the plugin
  list. Code that matched the old message text needs updating.
- `pluginConfig()` and `ctx.config()` in lifecycle and event handlers return the
  config with `overrideConfig` applied. `setPluginConfig()` and `ctx.setConfig()`
  still return what was saved.
- `Messages` has a new `pluginDisabled(label, scope)` entry. The `messages`
  option takes a partial object, so existing options keep working; code that
  builds a complete `Messages` object of its own has to add it.

### Fixed
- `attach()` refused a second call only when the first one had added a
  listener; a framework whose plugins had no events could be attached twice.

## [0.1.0] - 2026-12-02

First public release.

### Added
- `definePlugin`, `defineCommand` and `defineComponent`: plugins with commands,
  subcommands, components, client events and `onLoad`/`onReady`/`onUnload`
  hooks, with the config type carried into every handler.
- Plugin validation and a registry that report every problem in one
  `DefinitionError` (names, descriptions, levels, cooldowns, versions,
  duplicates within and across plugins).
- Typed per-guild config: `field.boolean/number/string/choice/snowflake/list/record`,
  defaults, fallback for bad stored values, and patch checks that reject
  unknown, unsafe or invalid keys.
- `ConfigStore` with `MemoryConfigStore` and `MongoConfigStore`, and a
  `ConfigService` with a TTL cache and shared in-flight reads. Writes and
  resets for a guild run one after another, a reset waits for a save already
  on its way, and `invalidate()` detaches reads in flight so they can't put
  an old value back in the cache.
- Permission levels (everyone, moderator, admin, owner, developer) from
  Discord permissions, with per-guild user, role and command overrides.
  Overrides that can't be read refuse the run.
- Autocomplete checks the command's (or subcommand's) level, overrides
  included, before calling the plugin; members below it get no choices.
- Cooldowns per command, subcommand and component, scoped to user, channel,
  guild or global, given back when a handler fails.
- Versioned customIds (`prefix:plugin:handler:vN:args`) with escaping, a
  100-character check, accepted older versions, owner-only buttons and a
  stale-button reply.
- `safeReply`, which never throws and never pings.
- Slash-command payloads and `registerCommands` for global or per-guild
  registration.
- `declaredLevel` and `levelFromPermissions` for help pages.
- Fork options: branding, customId prefix, owner ids, Premium hooks,
  replaceable member-facing messages, logger and error hook.
- `examples/basic-bot`, a complete small bot built on the framework.

[0.1.0]: https://github.com/watispro1/MythicalPluginMk3/releases/tag/v0.1.0
