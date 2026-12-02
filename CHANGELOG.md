# Changelog

Notable changes to MythicalPluginMk3, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[semver](https://semver.org). Before 1.0.0 a minor release may change the API;
the changelog says when it does.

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
