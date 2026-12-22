# Changelog

Notable changes to MythicalPluginMk3, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[semver](https://semver.org). Before 1.0.0 a minor release may change the API;
the changelog says when it does.

## 0.9.0 (2026-12-22)

Pre-1.0 polish release: runtime drain fixes, ergonomic interaction contexts,
typed component builders, declarative `defer`, pluggable distributed cooldowns,
idiomatic Prometheus histograms and health gauges, CLI `diff` / `deploy`,
cleaner subpath exports, and a completely rebuilt documentation website.

### Breaking Changes
- **Subpath exports cleaned up:**
  - `MongoConfigStore` and `MongoConfigCollection` moved from `mythicalpluginmk3`
    to `mythicalpluginmk3/storage/mongo` (matching `sqlite`, `redis`, `postgres`).
  - UI & modal helpers (`defineModal`, `readModalFields`, `confirmButtons`,
    `paginationButtons`, `pagedSelectMenu`, `paginateItems`) moved to
    `mythicalpluginmk3/ui`.
  - `Scheduler`, `createScheduler`, `MAX_TIMER_DELAY_MS`,
    `createConcurrencyLimiter`, and `createTokenBucket` moved to
    `mythicalpluginmk3/scheduler`.
- **Removed filler exports:** `replyAndFollowUp`, `shardInfo`, `isPrimaryShard`,
  and `ShardStatus` have been removed.
- **`AutocompleteContext<S>`:** `autocomplete` handlers now take a single
  `ctx: AutocompleteContext<S>` argument (`ctx.interaction`, `ctx.config`,
  `ctx.log`, `ctx.service()`, `ctx.requireService()`, `ctx.premium`,
  `ctx.commandPath`) instead of `(interaction, { config })`.
- **Async `ctx.useCooldown()`:** `ctx.useCooldown(key, ms)` now returns
  `Promise<number | null>` so distributed `CooldownStore` implementations work
  consistently across gates and manual plugin cooldowns.
- **Prometheus duration histograms:** `metricsToPrometheus()` now exports
  `handler_duration_seconds` histograms (`_bucket`, `_sum`, `_count`) in seconds
  instead of all-time `handler_duration_ms_avg` / `handler_duration_ms_max`
  gauges.

### Added
- **`ctx.setConfig(patch)`** on `CommandContext`, `ContextMenuContext`, and
  `ComponentContext` (throws `FrameworkError("guild_only")` in DMs).
- **Per-subcommand `autocomplete`** on `SubcommandDefinition<S>`, plus
  autocomplete error reporting (`plugin.onError`), metrics (`kind: "autocomplete"`),
  and in-flight tracking.
- **Typed component builders:** `defineButton<S>` (`ButtonContext<S>`) and
  `defineSelectMenu<S>` (`SelectMenuContext<S>`) with runtime interaction-kind
  guards, plus `guildOnly` and `botPermissions` gates on `ComponentDefinition<S>`.
- **Declarative `defer`:** `defer: true | "ephemeral" | "update"` on commands,
  subcommands, context menus, and components (automatically falls back to
  ephemeral `deferReply` when `"update"` is used on non-button/select interactions).
- **Richer & per-plugin middleware:** `MiddlewareContext` now exposes `config`,
  `branding`, `log`, `service()`, and `requireService()`. Plugins may declare
  their own `middleware` array running inside global middleware.
- **Pluggable `CooldownStore` & `RedisCooldownStore`:** pass `cooldownStore` to
  `createFramework()`. `RedisCooldownStore` (from `mythicalpluginmk3/storage/redis`)
  uses atomic `SET ... PX ... NX` and `PTTL`.
- **Prometheus health metrics:** `healthToPrometheus()` and optional `health`
  option on `metricsToPrometheus()` (auto-included by `createObservabilityHandler`
  on `GET /metrics`).
- **CLI `diff` and `deploy`:** `mythical diff` and `mythical deploy` (`--global`,
  `--guild`, `--app-id`, `--token`, `--dry-run`, `--force`), backed by
  normalized `diffCommands()` and `ReadableCommandRest`.
- **Rebuilt static documentation website** in `docs/` with a 3-column docs
  layout, scroll-spy TOC, subpath-filterable API reference, instant search
  palette, and updated starter generator.

### Fixed
- **In-flight interaction draining:** `framework.idle()`, `unload()`,
  `unloadPlugin()`, and `reloadPlugin()` now wait for running slash commands,
  context menus, components, and autocomplete handlers before tearing down.
- **Metric cleanup:** `unloadPlugin()` now removes the unloaded plugin's entries
  from `framework.metrics()`.

## 0.8.0 (2026-12-22)

Write commands and handlers without a plugin, generate standalone handler files
from the CLI, and export config schemas as JSON Schema. Nothing from 0.7.0 was
removed, and there are still no runtime dependencies.

### Added
- **Standalone app (`app` option).** `createFramework({ app })` and
  `createTestHarness({ app })` run commands, components, context menus and
  client events without a plugin wrapper. `defineApp({ name, config, commands,
  contextMenus, components, events })` groups them and marks the object so
  `mythical validate` finds it. `defineEvents({ ... })` defines event handlers.
  The app is stored as a plugin named `app` (`APP_NAME`), so gates, config,
  cooldowns, customIds, middleware, health and config helpers work the same as
  for a plugin. `plugins` is now optional, and `FrameworkOptions<S>` and
  `TestHarnessOptions<S>` pass the app's config type to its handlers. An
  `app.name` that matches a plugin throws a `DefinitionError`. New exports:
  `defineApp`, `defineEvents`, `APP_NAME`, `isAppDefinition`,
  `isCommandDefinition`, `isComponentDefinition`,
  `isContextMenuDefinition`, `isEventsDefinition` and `PluginEvents`.
- **CLI handler commands.** `mythical create-command`,
  `mythical create-component`, `mythical create-context-menu` and
  `mythical create-event` write standalone handler files in TypeScript, ESM or
  CommonJS, with an optional `--test` file. They write to `src/commands`,
  `src/components`, `src/context-menus` and `src/events` by default, and the
  test file uses `createTestHarness({ app })`. `mythical init` now starts with
  a standalone `ping` command wired through `app`. `mythical validate` finds
  exported handlers and config modules that export `app`, `plugins`,
  `commands`, `components`, `contextMenus` or `events`.
- **JSON Schema export.** `configJsonSchema(schema, { title, description })`
  returns a JSON Schema draft 2020-12 object for a config schema, with every
  field's type, limits, choices and default. Unknown properties are
disallowed. Limits that JSON Schema cannot express are left out (regex flags
  other than none, and defaults JSON cannot carry). New exports:
  `configJsonSchema`, `JSON_SCHEMA_DIALECT`, `ConfigJsonSchema` and
  `ConfigJsonSchemaOptions`.
- **Docs.** New guide `docs/standalone.md`, a "Commands without a plugin"
  section in the README, new CLI sections in `docs/cli.md`, and API reference
  entries for the new exports.

### Changed
- `FrameworkOptions.plugins` is optional when `app` is given.
- `field` definitions record their JSON Schema constraints and validate limits
  when the schema is built.

## 0.7.0 (2026-12-21)

An official CLI, a richer test harness with a virtual clock and interaction
sessions, metrics and health export helpers in a new observability subpath,
SQLite, Redis and Postgres config store adapters, and new guides. Nothing from
0.6.0 was removed, and there are still no runtime dependencies.

### Added
- **CLI (`mythical`).** The package now has a `bin` entry (`dist/cli.js`):
  `mythical init [dir]` scaffolds a TypeScript bot (package.json, tsconfig,
  `.env.example`, `.gitignore`, `src/index.ts`, one example plugin);
  `mythical create-plugin <name>` writes a TypeScript, ESM or CommonJS plugin
  (plus a `node:test` file with `--test`, which runs with `node --test`);
  `mythical validate [files...]` loads a
  `mythical.config.ts/.js/.mjs/.cjs` or plugin files and reports every problem
  from `validatePlugin` and `validateRegistry` without a client or network.
  Bad names, existing files and non-empty folders fail loudly before anything
  is written. Zero runtime dependencies; flags only.
- **Test harness virtual clock.** `createTestClock()` provides `now()`,
  `advance(ms)`, `setTimeout`/`clearTimeout` and `pending`. The harness exposes
  `h.clock`, `h.now()` and `await h.advance(ms)`. Framework option `now`
  (default `Date.now`) drives cooldowns and guild data export timestamps;
  `SchedulerOptions.timers` accepts injected timer functions.
- **Interaction sessions.** `h.session(defaults)` runs command, menu, button,
  select and modal steps with shared user/guild/permission defaults, tracks
  `session.last`, and adds `session.pressFromReply()` with the new
  `customIdInReply()` helper.
- **Payload snapshots.** `h.payloads()` and `snapshotPayloads()` return sorted,
  key-stable copies of command and context-menu registration payloads.
- **Observability subpath (`mythicalpluginmk3/observability`).**
  `metricsToPrometheus(metrics, { prefix })` renders Prometheus text 0.0.4;
  `createObservabilityHandler({ framework })` serves `GET /health` (200/503
  JSON), `GET /metrics` (Prometheus text or JSON), 404 and 405;
  `createObservabilityServer()` starts a localhost-bound `node:http` server with
  `close()`. Uses only `node:http`; no auto-start and no built-in auth.
- **Storage adapters (`mythicalpluginmk3/storage/*`).** Three zero-dependency
  `ConfigStore` implementations that take an injected client:
  `SqliteConfigStore` (`/storage/sqlite`, works with better-sqlite3 and
  node:sqlite), `RedisConfigStore` (`/storage/redis`, one hash per guild) and
  `PostgresConfigStore` with `ensurePostgresSchema` (`/storage/postgres`,
  values in JSONB). All reject bad guild ids, plugin keys and non-identifier
  table names, and copy values in and out.
- **Docs.** New guides: `docs/services-and-events.md`, `docs/cli.md` and
  `docs/observability.md`, plus README sections for the CLI, harness additions,
  storage adapters and observability export. The API reference now covers the
  `/observability` and `/storage/*` subpath exports too.

### Changed
- `FrameworkOptions` accepts `now?: () => number` for tests; `SchedulerOptions`
  accepts `timers?: SchedulerTimers`. Defaults keep the previous behaviour.

## 0.6.0 (2026-12-18)

Typed inter-plugin services and event bus, subcommand groups, user and message
context menus, automatic bot-permission checks, composable middleware, runtime
telemetry metrics, Discord native localizations, UI confirmation/pagination
helpers, a zero-dependency JSON file config store, and smart command sync +
diffing. Nothing from 0.5.0 was removed.

### Added
- **Typed inter-plugin services.** Plugins can expose a service via
  `provides(ctx)` (run right after `onLoad`, refreshed automatically on
  `reloadPlugin`, and cleared on unload). Export a typed handle with
  `defineServiceKey<T>(plugin)` and read it from any lifecycle, event, command,
  context-menu or component context via `ctx.service(key)` /
  `ctx.requireService(key)` (or `framework.service(key)` /
  `framework.requireService(key)`). Adds `ERROR_CODES.serviceUnavailable`.
- **Typed inter-plugin event bus.** Define typed event keys with
  `defineEventKey<T>(name)`, emit with `ctx.emitEvent(key, payload)` /
  `framework.emitEvent(key, payload)`, and subscribe with
  `ctx.onEvent(key, handler)` / `framework.onEvent(key, handler)`. Plugin
  subscriptions are removed automatically on unload/reload, paused while a
  plugin is disabled, and errors are isolated to `onError`.
- **Subcommand groups.** `CommandDefinition.subcommandGroups` supports full
  three-level Discord slash commands (`/config channel set`) with gate
  inheritance (`subcommand -> group -> command`), validation, registration,
  autocomplete, `declaredLevel`, and shorthand `"config channel set"` in
  `mythicalpluginmk3/testing`.
- **User & message context menus.** Plugins can declare `contextMenus` (with
  `defineContextMenu`), built via `buildContextMenu` / `contextMenuPayloads` /
  `framework.contextMenuPayloads()` / `framework.allCommandPayloads()`, routed
  automatically by `attach(client, { interactions: true })`, `runContextMenu`,
  and `handleContextMenu`, and testable via `h.userMenu()` / `h.messageMenu()`
  and `mockContextMenu`. `registerCommands` now enforces Discord's
  `MAX_USER_CONTEXT_MENUS` (5) and `MAX_MESSAGE_CONTEXT_MENUS` (5) limits.
- **Bot permission enforcement.** `botPermissions` on commands, subcommands,
  subcommand groups and context menus are now checked automatically against
  `interaction.appPermissions` in guilds, replying with the new
  `messages.missingBotPermissions(permissions)` message instead of failing at
  the Discord API.
- **Composable middleware.** `createFramework({ middleware: [...] })` wraps
  commands, context menus and components in onion order after gates pass, for
  telemetry, timing, maintenance mode, blacklists or audit logging.
- **Runtime telemetry metrics.** `framework.metrics()` tracks per-handler
  invocation counts, error counts, and average/max latency in milliseconds;
  `formatMetrics(metrics)` formats a readable summary and
  `framework.resetMetrics()` clears counters.
- **Native Discord localizations.** `nameLocalizations` and
  `descriptionLocalizations` on commands, subcommands, subcommand groups and
  context menus are forwarded into Discord registration payloads.
- **UI confirmation & pagination helpers.** `confirmButtons()`,
  `paginateItems()`, and `paginationButtons()` in the ergonomics module build
  ready-to-send Discord button rows with auto-disabled bounds.
- **JSON file storage adapter.** `JsonFileConfigStore(filePath)` persists
  per-guild config to disk with zero external dependencies, serialized writes,
  and atomic temp-file renames.
- **Smart command sync & diffing.** `diffCommands(previous, next)` returns
  `{ added, removed, changed, unchanged }` across slash commands and context
  menus, and `syncCommands(rest, applicationId, payloads, target, options)`
  hashes, diffs, and skips Discord REST registration when nothing changed.

### Fixed
- Windows test compatibility: `test/package-types.test.ts` and
  `test/docs-site.test.ts` now use NTFS directory junctions (`"junction"`) on
  Windows instead of symlinks that require elevated privileges.

## 0.5.0 (2026-12-12)

Hot reload, scoped resources, dependency version ranges, plugin health, a test
harness, and proper ES module types. A minor release: nothing was removed, and
the changes in behaviour are bug fixes listed under Fixed.

### Added
- **ES module types.** The package now ships `.d.mts` types and an `.mjs`
  entry next to the CommonJS build, chosen by the `import`/`require`
  conditions of the exports map. Under `"moduleResolution": "NodeNext"` an ES
  module bot's discord.js `Client` and the framework's are now the same type,
  so `framework.attach(client)` type-checks (it failed with "Client is not
  assignable to Client" in 0.4). `import` and `require` share one instance.
- **Hot reload.** `framework.reloadPlugin(name, replacement?)` swaps a plugin
  for a new version (or restarts it); plugins that depend on it are unloaded
  first and loaded again after it. A replacement that fails the definition
  checks throws before anything is torn down. `framework.loadPlugin(plugin)`
  and `framework.unloadPlugin(name)` add and remove plugins at runtime. All
  three return `{ plugins, commandsChanged }` so the host knows when to
  register commands again.
- **Scoped resources.** `ctx.on(event, handler)`, `ctx.setTimeout`,
  `ctx.setInterval` and `ctx.onCleanup(fn)` on every lifecycle and event
  context. They are released automatically when the plugin unloads or is
  reloaded; `ctx.on` listeners also follow `disablePlugin`/`enablePlugin`.
- **Dependency version ranges.** Plugins can declare `version: "1.2.0"`, and
  `dependsOn` entries can carry a semver range: `"economy@^1.2.0"`. A range
  the dependency doesn't satisfy is a `DefinitionError` at startup. The
  matcher (`satisfies`, `parseVersion`, `compareVersions`, `isValidRange`,
  `parseDependency`) is exported and has no dependencies.
- **Lifecycle hooks.** `onError(ctx, error, { where })` on a plugin hears about
  failures of its commands, components, events, scoped listeners, timers and
  cleanups. `validateConfig(values)` checks a whole config across fields
  before it is saved and rejects it with a `ConfigValidationError`.
- **Scoped logger.** `ctx.log` is now the host logger scoped to the plugin:
  `child({ plugin })` for loggers that have it (pino, winston), otherwise a
  `[name] ` prefix. `framework.pluginLogger(name)` and `createScopedLogger`.
- **Health.** `framework.health()` gives each plugin's status (registered,
  loaded, failed, unloaded), listeners, timers, running handlers, error count
  and last error, plus an overall `ok` and readable `problems`;
  `formatHealth(health)` prints it for an owner-only status command.
  `framework.pluginStatus(name)`, `framework.idle()` and
  `diagnostics().pluginStatus`.
- **Testing helper.** `mythicalpluginmk3/testing`: `createTestHarness({ plugins })`
  runs plugins through a real framework with a `MockClient`, and
  `h.command()`, `h.press()`, `h.select()`, `h.submitModal()`,
  `h.autocomplete()` and `h.emit()` return the replies they produced. The
  mocks (`mockCommand`, `mockButton`, `mockSelect`, `mockModal`,
  `mockAutocomplete`) and `recordingLogger` are exported too.
- Config: `field.custom(default, check)` for your own rules and
  `field.integer(default, rules)`.
- `drainTimeoutMs` option: how long unloading waits for running handlers
  (default 10 seconds).

### Fixed
- `load()` called twice ran every `onLoad` twice; it now loads only plugins
  that aren't loaded yet and retries the ones that failed. Concurrent calls
  run once.
- `unload()` ran `onUnload` for plugins whose `onLoad` failed, and ran it again
  on a second `unload()`.
- A plugin whose `onLoad` failed still received events and `onReady`; its
  listeners now stay off until a later `load()` succeeds.
- Listeners were removed from the most recent client: after
  `ready(otherClient)`, `disablePlugin` and `unload` left the original
  client's listeners attached. Each listener now comes off the client it was
  added to.
- `unload()` ran `onUnload` while event handlers were still running; it now
  waits for them (up to `drainTimeoutMs`).
- Lifecycle operations (`load`, `ready`, `unload`, `enablePlugin`,
  `disablePlugin` and the hot-reload calls) could interleave; they now run one
  at a time, and a hook that starts another one doesn't deadlock.
- A `field.list` or `field.record` default was shared and mutable: a handler
  pushing to it changed the default of every guild. Defaults are frozen copies.
- `onConfigChange` reported a record as changed when only its key order
  differed.
- `setPluginConfig(plugin, guild, null)` threw a `TypeError`; a patch that
  isn't an object is now a `ConfigValidationError`.
- Scheduler: a `cancel()` while a `scheduleOnce`/`scheduleInterval` store save
  was in flight was undone when the save finished; the cancel now wins, and
  of two racing schedules of one id the later one wins.

### Changed
- `dependsOn` errors name the bad entry. `diagnostics()` has a
  `pluginStatus` field. The package's `exports` map has `import` and
  `require` conditions and a `./testing` subpath (`typesVersions` covers
  older `moduleResolution` settings).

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
