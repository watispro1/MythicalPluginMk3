# MythicalPluginMk3

[![npm version](https://img.shields.io/npm/v/mythicalpluginmk3.svg)](https://www.npmjs.com/package/mythicalpluginmk3)
[![npm downloads](https://img.shields.io/npm/dm/mythicalpluginmk3.svg)](https://www.npmjs.com/package/mythicalpluginmk3)
[![docs](https://img.shields.io/badge/docs-watispro1.github.io-12675a.svg)](https://watispro1.github.io/MythicalPluginMk3/)

**Website and docs: <https://watispro1.github.io/MythicalPluginMk3/>**
([quick start](https://watispro1.github.io/MythicalPluginMk3/#quickstart) ·
[API reference](https://watispro1.github.io/MythicalPluginMk3/api.html) ·
[plugin generator](https://watispro1.github.io/MythicalPluginMk3/generator.html) ·
[FAQ](https://watispro1.github.io/MythicalPluginMk3/faq.html) ·
[migrating from 0.3](https://watispro1.github.io/MythicalPluginMk3/migration.html))

A small plugin framework for [discord.js](https://discord.js.org) v14 bots.
It sits on top of discord.js and does not replace it: handlers get the real
discord.js interaction, and everything Discord offers stays available.

What it gives a bot:

- **Plugins** with commands, subcommands, buttons/menus/modals, client events
  and lifecycle hooks, defined with `definePlugin`. Plugins can depend on
  each other and are started and stopped in dependency order.
- **Switches:** turn a plugin off for the whole bot without a restart, or let
  a server turn it off for itself.
- **Checked definitions.** Every problem in every plugin is reported in one
  error at startup. Nothing is skipped with a warning.
- **Per-guild config** with a typed schema and defaults, read through a storage
  adapter (MongoDB and in-memory included) with a short cache.
- **Permission levels** worked out from Discord permissions, with per-guild
  overrides by user, role and command.
- **Cooldowns** per command, subcommand or component, per user, channel, guild
  or globally.
- **Versioned customIds** for buttons that keep working for months, with a
  router that tells an old button from a broken one and always answers.
- **Slash-command registration** (global or per guild) built from the plugins.
- **Helpers for real bots:** a scheduler with persistence, guild join/leave
  hooks with optional data purge, modal and paged-select helpers, rate
  limiters, autocomplete helpers, config migrations, sharding info and
  diagnostics.
- **Fork-friendly settings:** the bot name, customId prefix, Premium checks,
  owner ids and every member-facing message are options.

Status: 0.4.1. The API may still change before 1.0; the
[changelog](./CHANGELOG.md) says when it does. MIT licensed.

## Install

```bash
npm install mythicalpluginmk3 discord.js
```

or in `package.json`:

```json
"dependencies": {
  "discord.js": "^14.28.1",
  "mythicalpluginmk3": "^0.4.1"
}
```

Node 22 or newer. discord.js is a peer dependency, so your bot picks its
version. The package ships compiled CommonJS with its TypeScript types.

## Quick start

```ts
import { Client, Events, GatewayIntentBits, REST } from "discord.js";
import { MemoryConfigStore, createFramework, registerCommands } from "mythicalpluginmk3";
import { greetPlugin } from "./plugins/greet";

const framework = createFramework({
  branding: { name: "Mybot" },
  store: new MemoryConfigStore(),
  plugins: [greetPlugin],
  defaultCooldownMs: 1500,
});

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
// Let the framework answer slash commands, autocomplete and components itself.
framework.attach(client, { interactions: true });

client.once(Events.ClientReady, (c) => {
  void (async () => {
    await framework.load();
    await framework.ready(c);
    const rest = new REST().setToken(process.env.DISCORD_TOKEN!);
    await registerCommands(rest, c.user.id, framework.commandPayloads(), { scope: "global" });
  })();
});

void client.login(process.env.DISCORD_TOKEN);
```

`createFramework` throws a `DefinitionError` listing every invalid option or
plugin problem, so a broken plugin stops the bot at startup instead of
disappearing.

## A full example bot

[`examples/basic-bot`](./examples/basic-bot) is a complete bot you can copy
out and run. It has two plugins:

- **greet**: `/hello` with an owner-only "Again" button, and
  `/greeting show|set` where `set` is admin-only and saves per-server config.
- **notes**: `/note read|save`, staff notes stored in config, with
  autocomplete that only moderators get answers from.

```bash
cp -r examples/basic-bot ~/my-bot && cd ~/my-bot
npm install
cp .env.example .env   # fill in DISCORD_TOKEN, and DEV_GUILD_ID while testing
npm run dev
```

Invite the bot with the `bot` and `applications.commands` scopes. With
`DEV_GUILD_ID` set, commands register in that server only and show up at once;
without it they register globally.

## A plugin

```ts
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from "discord.js";
import { defineCommand, defineComponent, definePlugin, field } from "mythicalpluginmk3";

const config = {
  greeting: field.string("Hello", { maxLength: 100 }),
  privateByDefault: field.boolean(false),
};
type Config = typeof config;

const hello = defineCommand<Config>({
  name: "hello",
  description: "Say hello",
  cooldown: 3000,
  options: (b) => b.addUserOption((o) => o.setName("who").setDescription("Who to greet")),
  async run(ctx) {
    const who = ctx.interaction.options.getUser("who") ?? ctx.interaction.user;
    const again = new ButtonBuilder()
      .setCustomId(ctx.customId("again", ctx.userId)) // "mybot:greet:again:v1:<user id>"
      .setLabel("Again")
      .setStyle(ButtonStyle.Secondary);
    await ctx.interaction.reply({
      content: `${ctx.config.greeting}, ${who}!`, // ctx.config is typed: { greeting: string; privateByDefault: boolean }
      components: [new ActionRowBuilder<ButtonBuilder>().addComponents(again)],
      allowedMentions: { users: [who.id] },
    });
  },
});

const again = defineComponent<Config>({
  name: "again",
  version: 1,
  label: "/hello",
  ownerArg: 0, // only the user in argument 0 may press it
  async run(ctx) {
    await ctx.interaction.reply({ content: ctx.config.greeting, flags: MessageFlags.Ephemeral });
  },
});

export const greetPlugin = definePlugin({
  name: "greet",
  config,
  commands: [
    hello,
    {
      name: "greetings",
      description: "Manage greetings",
      level: "admin",
      subcommands: [
        { name: "show", description: "Show the greeting", level: "everyone", run: async (ctx) => { await ctx.replyPrivately(ctx.config.greeting); } },
        { name: "reset", description: "Reset to the default", run: async (ctx) => { await ctx.replyPrivately("Done."); } },
      ],
    },
  ],
  components: [again],
  events: {
    guildCreate: (ctx, guild) => ctx.log.info(`Joined ${guild.id}`),
  },
  onLoad: (ctx) => ctx.log.debug(`${ctx.plugin} loaded`),
});
```

Before a handler runs, the framework checks, in order: guild-only, whether
the plugin is switched on (bot-wide, then in the server), the member's level,
Premium, the button owner, then the cooldown. The first check
that fails answers the member privately and the handler is not called. A
cooldown slot is given back when the handler throws.

### Contexts

Commands get `CommandContext`, components get `ComponentContext`:

| Field | What it is |
| --- | --- |
| `interaction` | The discord.js interaction. |
| `config` | This guild's config, typed from the schema (defaults in DMs). |
| `configIssues` | Stored values that were ignored because they don't fit the schema. |
| `level` | The member's permission level. |
| `premium` | `isPremium()` and `limit(key, free)` from the host's Premium hooks. |
| `customId(handler, ...args)` | A customId for one of this plugin's components. |
| `replyPrivately(text)` | Reply, edit or follow up as the interaction allows; never throws; never pings. |
| `useCooldown(key, ms)` | A cooldown the plugin keeps itself: `null` when free (and starts it), else seconds left. |
| `args`, `version` | Components only: the customId arguments and the version it was made with. |

Lifecycle and event handlers get `LifecycleContext` / `EventContext`, with
`config(guildId)`, `setConfig(guildId, patch)`, `enabledIn(guildId)`,
`useCooldown(key, ms)` and, for events, `client`.

## Dependencies, switches and config hooks

These are covered in [docs/plugins.md](./docs/plugins.md):

- `dependsOn` and the order hooks run in.
- `disablePlugin` / `enablePlugin` for the whole bot, and
  `setPluginEnabledIn` for one server (`canDisable: false` opts out).
- `onConfigChange`, the `overrideConfig` option, `reservedCommands` and
  `useCooldown`.

## Config

A schema is an object of fields. Each field has a default and checks stored
values:

| Builder | Value |
| --- | --- |
| `field.boolean(def)` | `true` / `false` |
| `field.number(def, { min, max, integer })` | a finite number |
| `field.string(def, { minLength, maxLength, pattern })` | text |
| `field.choice(["a", "b"], "a")` | one of the choices (typed as the union) |
| `field.snowflake(def?)` | a Discord id or `null` |
| `field.list(itemField, def, { max })` | a list of items |
| `field.record(valueField, def, { maxEntries, keyPattern })` | an id-keyed map |
| `field.nullable(innerField, def = null)` | the inner field's value, or `null` when unset |

Field rules are checked when the schema is built: `min` above `max`, or a
limit that isn't a number, throws at startup. A `pattern` or `keyPattern`
with the `g` or `y` flag is copied without them, since those flags make a
regex remember where it stopped and the same value would pass and fail in
turns.

A stored value that fails its field falls back to the default and is listed in
`configIssues`; unknown stored keys are ignored and listed too. Writes go
through `framework.setPluginConfig(plugin, guildId, patch)` (or
`ctx.setConfig` in lifecycle and event handlers), which rejects the whole patch
with a `ConfigValidationError` when any key is unknown, unsafe (`$`-prefixed,
dotted, `__proto__`) or invalid.

## Storage

Config is read through a `ConfigStore`:

```ts
interface ConfigStore {
  load(guildId: string, plugin: string): Promise<Readonly<Record<string, unknown>> | null>;
  save(guildId: string, plugin: string, values: Readonly<Record<string, unknown>>): Promise<void>;
  remove(guildId: string, plugin?: string): Promise<number>;
}
```

- `MemoryConfigStore` keeps everything in a Map (tests, single-process bots).
- `MongoConfigStore` keeps one document per guild and plugin. See
  [docs/storage.md](./docs/storage.md) for using it with Mongoose, caching
  across several processes, and writing an adapter for another database.

Both stores reject guild ids that aren't snowflakes and plugin keys that
aren't plugin names before anything reaches the database. Reads are cached
for `configCacheTtlMs` (60 seconds by default) and a write clears the cache
for that key at once.

To delete everything a guild stored (for example when the bot leaves or an
owner asks), call `framework.config.reset(guildId)`. It removes every plugin's
config, the permission overrides and the plugin switches, and clears the cache.
`framework.exportGuildData(guildId)` returns all of it first, for a data
request or a backup, and `attachGuildLifecycle(client, framework, { purgeOnLeave: true })`
resets a guild automatically when the bot is removed. See
[docs/storage.md](./docs/storage.md).

`onConfigReadError` decides what happens when a plugin's config can't be read
during an interaction: `"throw"` (default) fails it; `"defaults"` runs the
plugin with default config and logs a warning. Permission overrides never fall
back, because they can restrict as well as grant: when they can't be read the
run is refused with the `permissionsUnavailable` message.

## Permissions

Levels are numbers. The named ones:

| Name | Level | Who |
| --- | --- | --- |
| `everyone` | 0 | anyone |
| `moderator` | 50 | Kick, Ban, Manage Messages or Timeout Members |
| `admin` | 100 | Administrator or Manage Server |
| `owner` | 200 | the guild owner |
| `developer` | 1000 | a user in `botOwnerIds` |

Change which Discord permissions grant `admin` and `moderator` with the
`levelRules` option. Per-guild overrides are saved with
`framework.setPermissionOverrides(guildId, patch)`:

```ts
await framework.setPermissionOverrides(guildId, {
  roles: { "123456789012345678": 50 },   // this role counts as moderator
  users: { "234567890123456789": 0 },    // this user is treated as everyone
  commands: { greetings: 50, "greetings reset": 100, "greet/again": 0 },
});
```

A user override is exact; role overrides only raise a level. The guild owner
and bot owners can't be locked out. Command overrides match the exact path
first ("greetings reset"), then the top-level command, then what the plugin
declared. Components are named `plugin/handler`.

## Components and customIds

A customId is `prefix:plugin:handler:vN:arg1:arg2`, at most 100 characters
(longer ones throw when made). `:` and `%` inside arguments are escaped.

When a handler changes what its arguments mean, bump `version`. List older
versions it still understands in `accepts`. A press with any other version, an
unknown handler or a malformed id gets the `staleComponent` message instead of
Discord's "This interaction failed". Ids without the framework's prefix are
left alone (`runComponent` returns `false`), so a bot can run the framework next
to its own routes.

## Using it inside an existing bot

`attach(client)` without `interactions: true` only attaches plugin events. A bot
with its own interaction handler calls:

- `runCommand(interaction)` / `runComponent(interaction)`: return `false` when
  the framework doesn't own the command or id, and rethrow handler errors so
  the bot's own error reporting sees them.
- `handleCommand` / `handleComponent`: the same, but the framework answers
  errors itself with an error id (`messages.failed`) and calls `onError`.
- `commandBuilder(name)` / `commandPayloads()`: the slash-command data, for a
  bot that registers commands itself.
- `declaredLevel(name)` / `levelFromPermissions(bits)`: for a help page that
  lists only what a member can run (without the guild's overrides).

Pick a `customIdPrefix` none of your existing buttons start with, and the two
routers never collide.

Autocomplete goes through the same level check as the command: a member below
the command's (or subcommand's) level, after overrides, gets an empty list and
your handler isn't called.

## Command registration

`framework.commandPayloads()` returns the JSON for every plugin command, and
`registerCommands(rest, applicationId, payloads, target)` replaces the
application's commands in one scope:

```ts
await registerCommands(rest, appId, framework.commandPayloads(), { scope: "guild", guildId: devGuild }); // instant, one server
await registerCommands(rest, appId, framework.commandPayloads(), { scope: "global" });                  // every server
```

Each call replaces the whole set in that scope, so pass every command you
want there. More than `MAX_SLASH_COMMANDS` (100) slash commands in one scope
throws a `FrameworkError` with code `too_many_commands` before anything is
sent, and an application or guild id that isn't a Discord id throws too.

Registering on every start counts against Discord's rate limit. Store
`commandPayloadHash(payloads)` after a successful call and skip the next one
when it hasn't changed (the hash ignores command order):

```ts
const payloads = framework.commandPayloads();
const hash = commandPayloadHash(payloads);
if (hash !== (await kv.get("commandHash"))) {
  await registerCommands(rest, appId, payloads, { scope: "global" });
  await kv.set("commandHash", hash);
}
```
 Discord shows a command twice when it is registered both globally
and in a guild; register each command in one scope only. A command with
`guildOnly: true` is hidden in DMs, and `defaultMemberPermissions` sets who
sees it before a server changes it in its integration settings.

## Helpers (0.3.0 and 0.4.0)

| Helper | What it does |
| --- | --- |
| `createScheduler({ store, allowOverlap })` | One-shot (`scheduleOnce`) and recurring (`scheduleInterval`) jobs, with `cancel`, `has`, `get`, `size`, `list` and `restore()` from a `SchedulerStore`. Delays longer than `setTimeout` allows (`MAX_TIMER_DELAY_MS`, about 24.8 days) are split, so a 30-day reminder fires after 30 days. A handler may reschedule its own id. `allowOverlap: false` skips a recurring tick while the last run is still going. |
| `attachGuildLifecycle(client, framework, hooks)` | `onGuildJoin` / `onGuildLeave` hooks; clears the guild's cache on leave and, with `purgeOnLeave: true`, deletes its stored data. Returns a detach function. |
| `defineModal`, `readModalFields` | A modal handler with required/length rules per field. An optional field left empty passes its length rules. |
| `pagedSelectMenu(options, page)` | Slices select options into Discord's 25-per-page limit. |
| `replyAndFollowUp`, `safeReply` | `safeReply` replies, edits or follows up as the interaction allows. After a component's `deferUpdate()` it follows up rather than overwriting the message the button sits on. |
| `createConcurrencyLimiter(n)` | At most `n` calls at once; `active`, `pending`, `max`. |
| `createTokenBucket({ capacity, refillPerSecond })` | `take(n)`, `available()` and `msUntil(n)`, the wait before `n` tokens are there. |
| `filterChoices`, `memberChoices`, `roleChoices`, `channelChoices` | Autocomplete lists within Discord's 25 choices and 100 characters. `truncateText` never cuts an emoji in half. |
| `migrateConfig` | Upgrades stored config step by step; leaves config from a newer version alone. |
| `shardInfo`, `isPrimaryShard` | Run once-per-bot work on one shard only. |
| `framework.diagnostics()` | Plugins (all, enabled, disabled), command and component counts, config cache size, active cooldowns and recent lifecycle failures. |
| `framework.commandsByCategory()` | Commands grouped by `meta.category`, for help pages. |

Invalid inputs fail early: a NaN delay, interval, limit or token count throws
a `TypeError` instead of firing at once or blocking forever. Error ids from
`messages.failed` come from a cryptographic source and skip look-alike
characters, and an `onError` hook that throws is logged without stopping the
member's error reply.

## Building your own bot on it (forking)

Nothing in the framework assumes a bot. Set your own:

```ts
createFramework({
  branding: { name: "Mybot", color: 0x2b8a3e, supportUrl: "https://example.com/support" },
  customIdPrefix: "mybot",               // defaults to the name, lowercased
  botOwnerIds: ["123456789012345678"],
  store: new MongoConfigStore(myCollection),
  premium: {                             // leave out for a bot without Premium
    isPremium: (guildId) => billing.isActive(guildId),
    limit: (guildId, key, free) => billing.limit(guildId, key, free),
  },
  messages: { guildOnly: () => "Nur auf Servern." },  // reword or translate any reply
  logger: myLogger,
  plugins: [...],
});
```

Pick a `customIdPrefix` that none of your existing buttons start with, and
keep it once buttons are out: changing it makes every old button stale.

To change the framework itself, fork this repository, make your change with a
test, run `npm run build`, commit `dist/`, tag it, and point your bot at
`github:<you>/MythicalPluginMk3#<tag>` (forks install from git; the
published package is `mythicalpluginmk3` on npm). Fixes that would help everyone are
welcome back as pull requests; see [CONTRIBUTING.md](./CONTRIBUTING.md).

## Errors

| Error | When |
| --- | --- |
| `DefinitionError` | Invalid options or plugins; `issues` lists each one with its path. |
| `ConfigValidationError` | A config or override patch was rejected; nothing was saved. |
| `LifecycleError` | One or more lifecycle hooks threw (or were skipped because a dependency failed); the others still ran. |
| `FrameworkError` | Base class; `code` is one of `ERROR_CODES` (`custom_id_too_long`, `unknown_component`, `too_many_commands`, ...). `toJSON()` gives `{ name, code, message }` for structured loggers. |

## Development

```bash
npm ci
npm run typecheck   # src, tests and the example bot
npm run lint
npm test
npm run build       # then commit dist/
npm run check:dist  # dist/ matches src/
npm run docs        # regenerate the docs site in docs/
npm run check:docs  # the docs site matches src/, README, docs/*.md and CHANGELOG
```

The documentation site at <https://watispro1.github.io/MythicalPluginMk3/> is
the static site in `docs/`, deployed by `.github/workflows/pages.yml` on every
push to `main` that touches it. `npm run docs` regenerates its API reference,
guides, changelog, search index and sitemap from the source, the README and
`CHANGELOG.md`; `npm run check:docs` (run in CI) fails when they are stale.

## Licence

MIT, see [LICENSE](./LICENSE). Copyright (c) 2026 Alteric Turner (watispro1).
