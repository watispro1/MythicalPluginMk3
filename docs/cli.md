# CLI

Back to the [README](../README.md).

The package ships a zero-dependency command line tool, `djs-plugin`. It
scaffolds a TypeScript bot, adds a plugin or standalone handler, and checks
definitions without starting a Discord client.

```bash
npx djs-plugin init my-bot
cd my-bot
npm install
```

Or install it once in a project:

```bash
npm install --save-dev djs-plugin
npx djs-plugin --help
```

## `djs-plugin init [dir]`

Creates a small TypeScript bot in `dir` (default: the current folder):

```text
package.json     dependencies on discord.js and djs-plugin
tsconfig.json    strict TypeScript, output in dist/
.env.example     DISCORD_TOKEN, OWNER_ID, DEV_GUILD_ID
.gitignore       node_modules/, dist/, .env
src/index.ts     client start-up, framework attach, command registration, shutdown
src/commands/ping.ts    a standalone /ping command wired into createFramework({ app })
src/plugins/example.ts
```

- `--name <bot name>` sets the branding name and customId prefix. The default
  is the folder name. Nothing is hard-coded to a particular bot.
- A folder that is not empty is refused with an error before any file is
  written. Pass `--force` to write the scaffold into it. Other files in the
  folder are kept.
- The generated `package.json` depends on the same framework version as the
  CLI that created it.
- The generated `tsconfig.json` sets `allowJs` and `checkJs`, so JavaScript
  plugins in `src/` are type-checked by `npm run build` too.

## `djs-plugin create-plugin <name>`

Writes a plugin file in `src/plugins` by default:

```bash
npx djs-plugin create-plugin economy --dir src/plugins --test
```

- Default output is TypeScript (`economy.ts`). Use `--esm` for `.mjs` or
  `--cjs` (or `--js`) for CommonJS `.js`.
- Generated JavaScript plugins include JSDoc types (`Plugin` and
  `CommandContext` from `djs-plugin`), so editors give autocomplete
  and type errors wherever `allowJs` and `checkJs` are on.
- `--test` also writes a `node:test` file that runs the command through
  `createTestHarness`. Run it with `node --test` (for example
  `node --test src/plugins/economy.test.ts` on Node 22.18 or newer). The test
  imports the plugin with its `.ts` extension; the generated `tsconfig.json`
  sets `rewriteRelativeImportExtensions` so `tsc` accepts that too.
- The name must follow the framework's plugin name rule: start with a letter,
  then up to 31 lowercase letters, digits or dashes. Bad names fail with the
  same rule the framework uses at startup.
- Existing files are never overwritten; the command fails and names the file.
- Use `--dir <folder>` to write somewhere else.

## `djs-plugin create-command`, `create-component`, `create-context-menu` and `create-event`

Write standalone handlers for the framework's `app` option, with no plugin file:

```bash
npx djs-plugin create-command ping --test
npx djs-plugin create-component confirm
npx djs-plugin create-context-menu inspect-user --esm
npx djs-plugin create-event guildMemberAdd --cjs
```

- Default folders: `src/commands`, `src/components`, `src/context-menus` and
  `src/events`. Use `--dir <folder>` to write somewhere else.
- Default output is TypeScript. Use `--esm` for `.mjs` or `--cjs` (or `--js`)
  for CommonJS `.js`. Generated JavaScript files carry JSDoc types
  (`CommandDefinition`, `CommandContext`, `ComponentDefinition`, ...).
- `--test` also writes a `node:test` file that runs the handler through
  `createTestHarness({ app: { ... } })`.
- Names follow the framework's rules: commands use 1-32 lowercase letters,
  digits, `-` or `_`; components use lowercase letters, digits or `-`;
  context menus use 1-32 characters (shown title-cased); events use a
  discord.js client event name such as `guildMemberAdd`.
- Existing files are never overwritten; the command fails and names the file.

Add the generated export to the `app` option of `createFramework`, for example
`app: { commands: [pingCommand] }`.

## `djs-plugin validate [files...]`

Checks plugin and standalone handler definitions with `validatePlugin` and
`validateRegistry`, without a Discord client, login or network. It reports
every problem in one run and exits with code 1 when anything is wrong:

```bash
npx djs-plugin validate
npx djs-plugin validate src/plugins/economy.ts src/plugins/shop.ts
npx djs-plugin validate --config djs-plugin.config.ts
```

With no files, it looks in the current folder for `djs-plugin.config.ts`,
`djs-plugin.config.js`, `djs-plugin.config.mjs` or `djs-plugin.config.cjs` (first one
found). Three module shapes work:

```ts
// djs-plugin.config.ts: plugins plus optional reserved names and standalone handlers
import { defineCommand } from "djs-plugin";
import { greetPlugin } from "./src/plugins/greet";
import { shopPlugin } from "./src/plugins/shop";

export const plugins = [greetPlugin, shopPlugin];
export const reservedCommands = ["help"];
export const commands = [defineCommand({ name: "ping", description: "Pong", async run(ctx) { await ctx.replyPrivately("pong"); } })];
```

A config module can also export `app` (from `defineApp`), `components`,
`contextMenus` and `events`; standalone exports are collected into the app and
checked next to the plugins. Or a module can export plugins and handlers
directly (named exports, a default export, or an array of plugins):

```ts
// src/plugins/greet.ts
export const greetPlugin = definePlugin({ /* ... */ });

// src/commands/ping.ts (from djs-plugin create-command): checked as the app
export const pingCommand = defineCommand({ /* ... */ });
```

The checker catches everything the framework checks at startup: bad names and
descriptions, duplicate commands and custom menus across plugins, commands
that clash with the host's `reservedCommands`, dependency ranges, missing or
circular dependencies, bad cooldown and level values, component versions, and
so on.

### TypeScript files

Plugin and config files written in TypeScript are loaded with Node's built-in
type stripping. This needs **Node 22.18 or newer** (Node 24 works). Use plain
erasable TypeScript: no enums, namespaces, parameter properties or path
aliases. When Node cannot load `.ts` files at all, the CLI adds this hint to
the Node error. JavaScript files (`.js`, `.mjs`, `.cjs`) work on any supported
Node version.

## Exit codes and output

- `0`: the command worked, or the plugins are valid.
- `1`: bad arguments, a refused write, a module that failed to load, or
  validation problems. Errors go to stderr and list every problem.

`djs-plugin --help` prints usage, `djs-plugin --version` prints the framework
version. The commands are flag-driven and never prompt, so they work the same
in scripts, CI and a terminal.

## Diffing and deploying commands

Compare your local commands and context menus against what Discord currently has
registered without modifying anything:

```bash
djs-plugin diff --guild "$DEV_GUILD_ID"
djs-plugin diff --global
```

Deploy commands to Discord (skips the `PUT` call when remote commands already
match, unless `--force` is passed):

```bash
djs-plugin deploy --guild "$DEV_GUILD_ID" --dry-run
djs-plugin deploy --guild "$DEV_GUILD_ID"
djs-plugin deploy --global --force
```

Flags: `--config <file>`, `--global`, `--guild <id>` (defaults to
`DEV_GUILD_ID`), `--app-id <id>` (defaults to `DISCORD_APPLICATION_ID`),
`--token <token>` (defaults to `DISCORD_TOKEN`), `--dry-run`, and `--force`.
