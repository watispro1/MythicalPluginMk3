# Changelog

Notable changes to MythicalPluginMk3, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[semver](https://semver.org). Before 1.0.0 a minor release may change the API;
the changelog says when it does.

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
