# Basic Bot

A small Discord bot built with [MythicalPluginMk3](../../README.md). Copy this
folder anywhere and it runs on its own.

## Plugins

| Plugin | Commands | Shows |
| --- | --- | --- |
| `greet` | `/hello [who]`, `/greeting show`, `/greeting set` (admin) | config with defaults, saving config, an owner-only button, a cooldown, subcommand levels |
| `notes` | `/note read` (moderator), `/note save` (admin) | a record field, autocomplete behind a level, a cooldown scope, `onReady` |

## Run it

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications),
   add a bot, and copy its token.
2. Invite it with the `bot` and `applications.commands` scopes.
3. Then:

```bash
npm install
cp .env.example .env   # fill in DISCORD_TOKEN; DEV_GUILD_ID makes commands appear at once in that server
npm run dev
```

For production, `npm run build` and `npm start` with the same variables set
in your host's environment.

## Next steps

- Config lives in memory here and is lost on restart. Switch to
  `MongoConfigStore` (or your own adapter) as the main README shows.
- Add a plugin: a new file in `src/plugins`, then add it to `plugins` in
  `src/index.ts`. Startup fails with a list of problems if a definition is
  wrong.
- Give a role moderator rights in one server with
  `framework.setPermissionOverrides(guildId, { roles: { "<role id>": 50 } })`.
