# CLI

Back to the [README](../README.md).

The package ships a zero-dependency command line tool, `mythical`. It
scaffolds a TypeScript bot, adds a plugin, and checks plugin definitions
without starting a Discord client.

```bash
npx mythical init my-bot
cd my-bot
npm install
```

Or install it once in a project:

```bash
npm install --save-dev mythicalpluginmk3
npx mythical --help
```

## `mythical init [dir]`

Creates a small TypeScript bot in `dir` (default: the current folder):

```text
package.json     dependencies on discord.js and mythicalpluginmk3
tsconfig.json    strict TypeScript, output in dist/
.env.example     DISCORD_TOKEN, OWNER_ID, DEV_GUILD_ID
.gitignore       node_modules/, dist/, .env
src/index.ts     client start-up, framework attach, command registration, shutdown
src/plugins/example.ts
```

- `--name <bot name>` sets the branding name and customId prefix. The default
  is the folder name. Nothing is hard-coded to a particular bot.
- A folder that is not empty is refused with an error before any file is
  written. Pass `--force` to write the scaffold into it. Other files in the
  folder are kept.
- The generated `package.json` depends on the same framework version as the
  CLI that created it.

## `mythical create-plugin <name>`

Writes a plugin file in `src/plugins` by default:

```bash
npx mythical create-plugin economy --dir src/plugins --test
```

- Default output is TypeScript (`economy.ts`). Use `--esm` for `.mjs` or
  `--cjs` (or `--js`) for CommonJS `.js`.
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

## `mythical validate [files...]`

Checks plugin definitions with `validatePlugin` and `validateRegistry`, without
a Discord client, login or network. It reports every problem in one run and
exits with code 1 when anything is wrong:

```bash
npx mythical validate
npx mythical validate src/plugins/economy.ts src/plugins/shop.ts
npx mythical validate --config mythical.config.ts
```

With no files, it looks in the current folder for `mythical.config.ts`,
`mythical.config.js`, `mythical.config.mjs` or `mythical.config.cjs` (first one
found). Two module shapes work:

```ts
// mythical.config.ts: a config object with plugins and optional reserved names
import { greetPlugin } from "./src/plugins/greet";
import { shopPlugin } from "./src/plugins/shop";

export const plugins = [greetPlugin, shopPlugin];
export const reservedCommands = ["help"];
```

or a module that exports plugins directly (named exports, a default export, or
an array of plugins):

```ts
// src/plugins/greet.ts
export const greetPlugin = definePlugin({ /* ... */ });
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

`mythical --help` prints usage, `mythical --version` prints the framework
version. The commands are flag-driven and never prompt, so they work the same
in scripts, CI and a terminal.
