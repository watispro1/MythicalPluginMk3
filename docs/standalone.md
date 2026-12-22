# Commands and handlers without plugins

Back to the [README](../README.md).

The framework also works without plugins. Pass `commands`, `contextMenus`,
`components`, `events` and a typed `config` schema in the `app` option of
`createFramework` or `createTestHarness`:

```ts
import { createFramework, defineCommand, defineEvents, field, MemoryConfigStore } from "mythicalpluginmk3";

const config = {
  prefix: field.string("!"),
  enabled: field.boolean(true),
};

const ping = defineCommand<typeof config>({
  name: "ping",
  description: "Pong",
  guildOnly: true,
  async run(ctx) {
    await ctx.replyPrivately(ctx.config.enabled ? "pong" : "off");
  },
});

const events = defineEvents<typeof config>({
  guildCreate(ctx, guild) {
    ctx.log.info(`Joined ${guild.id}`);
  },
});

const framework = createFramework({
  branding: { name: "Mybot" },
  store: new MemoryConfigStore(),
  app: { config, commands: [ping], events },
});
```

`plugins` is optional, so an app can be the whole bot. Plugins and the app can
share one framework; their command names, context menus and config keys must
not clash.

## What the app gets

The app is an internal plugin named `app` (change it with `app.name`):

- The same gates as a plugin: guild-only, permission levels, per-guild
  overrides, Premium, cooldowns, bot permissions and middleware.
- Typed config in every handler: `ctx.config` for commands, message commands,
  components and context menus, and `ctx.config(guildId)` in event handlers.
- Versioned component customIds: `prefix:app:handler:v1:args`. Use
  `ctx.customId("again", userId)` inside a command, and
  `framework.customId("app", "again")` outside one.
- Health, diagnostics, metrics and `setPluginConfig("app", guildId, patch)`
  work the same as for a plugin.

`defineApp({ name, config, commands, messageCommands, contextMenus, components, events })`
groups the fields in one object. `mythical validate` recognises it, and so does
a config module that exports `app` or exports `commands`, `messageCommands`,
`components`, `contextMenus` or `events` next to `plugins`.

## CLI helpers

`mythical` writes standalone handler files too:

```bash
npx mythical create-command ping --test
npx mythical create-component confirm
npx mythical create-context-menu inspect-user
npx mythical create-event guildMemberAdd
```

Each command takes `--dir <folder>`, `--esm`, `--cjs`/`--js` and `--test`.
The generated files export one definition that you pass to `app`:

```ts
import { createFramework, MemoryConfigStore } from "mythicalpluginmk3";
import { pingCommand } from "./commands/ping";

const framework = createFramework({
  branding: { name: "Mybot" },
  store: new MemoryConfigStore(),
  app: { commands: [pingCommand] },
});
```

See [the CLI guide](./cli.md) for every flag and the name rules.

## Testing

`createTestHarness({ app: { commands: [ping] } })` runs the app through the real
framework, so `h.command("ping")`, `h.message("!ping")`, `h.press(...)`,
`h.userMenu(...)` and `h.emit(...)` work as they do for plugins.

Text (prefix) commands use the same `app` object: add `messageCommands` with
`defineMessageCommand`. See [message commands](./message-commands.md).
