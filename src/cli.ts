#!/usr/bin/env node
/**
 * The framework command line tool: scaffold a bot, add a plugin, or validate
 * plugins without a Discord client. Zero runtime dependencies; flags only, so
 * every command works the same in a terminal and in tests.
 */
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { FRAMEWORK_NAME, FRAMEWORK_VERSION } from "./meta";
import { pluginFileName, pluginTestFileName, generatePluginSource, generatePluginTestSource, type PluginTemplateLanguage, type GeneratedFile } from "./pluginTemplate";
import {
  generateHandlerSource,
  generateHandlerTestSource,
  handlerFileName,
  handlerTestFileName,
  type HandlerKind,
  type HandlerTemplateLanguage,
  type HandlerTemplateOptions,
} from "./handlerTemplate";
import { botScaffold, packageNameFrom } from "./cli/templates";
import { formatValidateResult, validatePlugins } from "./cli/validate";
import { deployCommands, diffRemoteCommands, formatDeployResult, formatDiffResult } from "./cli/deploy";
import type { RegistrationTarget } from "./registration";

const USAGE = `Usage: ${FRAMEWORK_NAME} <command> [options]

Commands:
  init [dir]                 Create a TypeScript bot project (default: current folder)
      --name <bot name>      Bot name used in branding (default: folder name)
      --force                Write into a folder that is not empty
  create-plugin <name>       Create a plugin file
      --dir <folder>         Where to write it (default: src/plugins)
      --esm                  Write an ES module (.mjs)
      --cjs, --js            Write a CommonJS module (.js)
      --test                 Also write a node:test file
  create-command <name>      Create a standalone slash command file
  create-component <name>    Create a standalone button/menu handler file
  create-context-menu <name> Create a standalone context menu command file
  create-event <name>        Create a standalone client event handler file
      --dir <folder>         Where to write it (default: src/commands, src/components, ...)
      --esm, --cjs, --js, --test
  validate [files...]        Check plugin, command and handler definitions without a client
      --config <file>        Config or plugin file (default: ${FRAMEWORK_NAME}.config.ts/.js/.mjs/.cjs)
  diff [files...]            Compare local commands against what Discord currently has registered
  deploy [files...]          Register commands with Discord (skips when unchanged)
      --config <file>        Config or plugin file (default: ${FRAMEWORK_NAME}.config.ts/.js/.mjs/.cjs)
      --global               Target global commands
      --guild <id>           Target a single guild (defaults to DEV_GUILD_ID if set)
      --app-id <id>          Discord application id (defaults to DISCORD_APPLICATION_ID)
      --token <token>        Discord bot token (defaults to DISCORD_TOKEN)
      --dry-run              Preview deploy diff without sending changes
      --force                Deploy even when commands are unchanged

  --help, -h                 Show this help
  --version, -v              Show the framework version
`;

interface CliIo {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
  readonly cwd: string;
}

class CliError extends Error {}

function writeFiles(baseDir: string, files: readonly GeneratedFile[], force: boolean): void {
  if (!force) {
    const existing = files.filter((f) => existsSync(join(baseDir, f.path)));
    if (existing.length) {
      throw new CliError(`refusing to overwrite existing file${existing.length === 1 ? "" : "s"}: ${existing.map((f) => f.path).join(", ")}\nUse --force to overwrite.`);
    }
  }
  for (const file of files) {
    const target = join(baseDir, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.content);
  }
}

function runInit(positionals: readonly string[], values: Record<string, unknown>, io: CliIo): number {
  if (values["js"] || values["esm"] || values["cjs"] || values["test"] || values["dir"] || values["config"]) {
    throw new CliError("init only takes --name and --force");
  }
  const rawDir = positionals[0] ?? ".";
  const dir = resolve(io.cwd, rawDir);
  const force = values["force"] === true;
  if (existsSync(dir)) {
    if (!statSync(dir).isDirectory()) throw new CliError(`${rawDir} exists and is not a directory`);
    if (!force && readdirSync(dir).length > 0) throw new CliError(`${rawDir} is not empty\nUse --force to write the scaffold into it.`);
  }
  const folderName = basename(dir);
  const botName = typeof values["name"] === "string" && values["name"].trim() ? values["name"].trim() : folderName || "bot";
  const files = botScaffold({ botName, packageName: packageNameFrom(folderName || botName) });
  writeFiles(dir, files, force);
  const next = dir === resolve(io.cwd) ? "Next: npm install" : `Next: cd ${rawDir} && npm install`;
  io.out(`Created ${files.length} files in ${dir}.\n${next}\n`);
  return 0;
}

function runCreatePlugin(positionals: readonly string[], values: Record<string, unknown>, io: CliIo): number {
  if (values["force"] || values["name"]) throw new CliError("create-plugin does not take --force or --name");
  const name = positionals[0];
  if (!name) throw new CliError("create-plugin needs a plugin name");
  const esm = values["esm"] === true;
  const cjs = values["cjs"] === true || values["js"] === true;
  if (esm && cjs) throw new CliError("choose either --esm or --cjs, not both");
  const language: PluginTemplateLanguage = esm ? "esm" : cjs ? "cjs" : "ts";
  const dir = resolve(io.cwd, typeof values["dir"] === "string" ? values["dir"] : join("src", "plugins"));
  let source: string;
  let testSource: string | null = null;
  try {
    source = generatePluginSource({ name, language });
    if (values["test"] === true) testSource = generatePluginTestSource({ name, language });
  } catch (error) {
    throw new CliError(error instanceof Error ? error.message : String(error));
  }
  const files: GeneratedFile[] = [{ path: pluginFileName(name, language), content: source }];
  if (testSource !== null) files.push({ path: pluginTestFileName(name, language), content: testSource });
  writeFiles(dir, files, false);
  io.out(`Created ${files.map((f) => join(dir, f.path)).join(" and ")}.\n`);
  return 0;
}

const HANDLER_DIRS: Record<HandlerKind, string> = {
  command: join("src", "commands"),
  component: join("src", "components"),
  "context-menu": join("src", "context-menus"),
  event: join("src", "events"),
};

function runCreateHandler(kind: HandlerKind, positionals: readonly string[], values: Record<string, unknown>, io: CliIo): number {
  if (values["force"] || values["name"]) throw new CliError(`create-${kind} does not take --force or --name`);
  const name = positionals[0];
  if (!name) throw new CliError(`create-${kind} needs a name`);
  const esm = values["esm"] === true;
  const cjs = values["cjs"] === true || values["js"] === true;
  if (esm && cjs) throw new CliError("choose either --esm or --cjs, not both");
  const language: HandlerTemplateLanguage = esm ? "esm" : cjs ? "cjs" : "ts";
  const dir = resolve(io.cwd, typeof values["dir"] === "string" ? values["dir"] : HANDLER_DIRS[kind]);
  const options: HandlerTemplateOptions = { kind, name, language };
  let source: string;
  let testSource: string | null = null;
  try {
    source = generateHandlerSource(options);
    if (values["test"] === true) testSource = generateHandlerTestSource(options);
  } catch (error) {
    throw new CliError(error instanceof Error ? error.message : String(error));
  }
  const files: GeneratedFile[] = [{ path: handlerFileName(options), content: source }];
  if (testSource !== null) files.push({ path: handlerTestFileName(options), content: testSource });
  writeFiles(dir, files, false);
  io.out(`Created ${files.map((f) => join(dir, f.path)).join(" and ")}.\n`);
  return 0;
}

async function runValidate(positionals: readonly string[], values: Record<string, unknown>, io: CliIo): Promise<number> {
  if (values["force"] || values["name"] || values["esm"] || values["cjs"] || values["js"] || values["test"] || values["dir"] || values["guild"] || values["global"] || values["app-id"] || values["token"] || values["dry-run"]) {
    throw new CliError("validate only takes plugin files and --config");
  }
  const config = typeof values["config"] === "string" ? [values["config"]] : [];
  const paths = config.length ? [...config, ...positionals] : [...positionals];
  const result = await validatePlugins({ cwd: io.cwd, paths });
  const { text, stream } = formatValidateResult(result);
  (stream === "stdout" ? io.out : io.err)(text);
  return result.ok ? 0 : 1;
}

async function runDiffOrDeploy(mode: "diff" | "deploy", positionals: readonly string[], values: Record<string, unknown>, io: CliIo): Promise<number> {
  if (values["name"] || values["esm"] || values["cjs"] || values["js"] || values["test"] || values["dir"]) {
    throw new CliError(`${mode} does not accept scaffold flags`);
  }
  if (mode === "diff" && (values["dry-run"] || values["force"])) {
    throw new CliError("diff does not take --dry-run or --force");
  }
  const isGlobal = values["global"] === true;
  const guildOpt = typeof values["guild"] === "string" ? values["guild"] : undefined;
  if (isGlobal && guildOpt) throw new CliError("choose either --global or --guild, not both");
  const envGuild = process.env["DEV_GUILD_ID"];
  let target: RegistrationTarget;
  let scopeLabel: string;
  if (isGlobal) {
    target = { scope: "global" };
    scopeLabel = "global";
  } else if (guildOpt || envGuild) {
    const guildId = guildOpt ?? envGuild!;
    target = { scope: "guild", guildId };
    scopeLabel = `guild ${guildId}`;
  } else {
    throw new CliError(`${mode} needs --global, --guild <id>, or DEV_GUILD_ID`);
  }
  const applicationId = (typeof values["app-id"] === "string" ? values["app-id"] : process.env["DISCORD_APPLICATION_ID"]) ?? "";
  if (!applicationId) throw new CliError(`${mode} needs --app-id <id> or DISCORD_APPLICATION_ID`);
  const token = typeof values["token"] === "string" ? values["token"] : process.env["DISCORD_TOKEN"];
  const config = typeof values["config"] === "string" ? [values["config"]] : [];
  const paths = config.length ? [...config, ...positionals] : [...positionals];

  if (mode === "diff") {
    const result = await diffRemoteCommands({ cwd: io.cwd, paths, applicationId, target, token });
    const { text, stream } = formatDiffResult(result, scopeLabel);
    (stream === "stdout" ? io.out : io.err)(text);
    return result.ok ? 0 : 1;
  }
  const result = await deployCommands({
    cwd: io.cwd,
    paths,
    applicationId,
    target,
    token,
    dryRun: values["dry-run"] === true,
    force: values["force"] === true,
  });
  const { text, stream } = formatDeployResult(result, scopeLabel);
  (stream === "stdout" ? io.out : io.err)(text);
  return result.ok ? 0 : 1;
}

async function run(argv: readonly string[], io: CliIo): Promise<number> {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
        name: { type: "string" },
        force: { type: "boolean" },
        dir: { type: "string" },
        esm: { type: "boolean" },
        cjs: { type: "boolean" },
        js: { type: "boolean" },
        test: { type: "boolean" },
        config: { type: "string" },
        global: { type: "boolean" },
        guild: { type: "string" },
        "app-id": { type: "string" },
        token: { type: "string" },
        "dry-run": { type: "boolean" },
      },
    });
  } catch (error) {
    throw new CliError(`${error instanceof Error ? error.message : String(error)}\nRun ${FRAMEWORK_NAME} --help for usage.`);
  }
  const values = parsed.values as Record<string, unknown>;
  if (values["help"] === true || (parsed.positionals.length === 0 && !values["version"])) {
    io.out(USAGE);
    return 0;
  }
  if (values["version"] === true) {
    io.out(`${FRAMEWORK_VERSION}\n`);
    return 0;
  }
  const [command, ...rest] = parsed.positionals;
  switch (command) {
    case "init":
      return runInit(rest, values, io);
    case "create-plugin":
      return runCreatePlugin(rest, values, io);
    case "create-command":
      return runCreateHandler("command", rest, values, io);
    case "create-component":
      return runCreateHandler("component", rest, values, io);
    case "create-context-menu":
      return runCreateHandler("context-menu", rest, values, io);
    case "create-event":
      return runCreateHandler("event", rest, values, io);
    case "validate":
      return runValidate(rest, values, io);
    case "diff":
      return runDiffOrDeploy("diff", rest, values, io);
    case "deploy":
      return runDiffOrDeploy("deploy", rest, values, io);
    default:
      throw new CliError(`unknown command "${String(command)}"\nRun ${FRAMEWORK_NAME} --help for usage.`);
  }
}

/* istanbul ignore next -- CLI entry point, exercised through a child process in tests */
async function main(): Promise<void> {
  const io: CliIo = {
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
    cwd: process.cwd(),
  };
  try {
    process.exitCode = await run(process.argv.slice(2), io);
  } catch (error) {
    if (error instanceof CliError) io.err(`Error: ${error.message}\n`);
    else io.err(`Error: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
    process.exitCode = 1;
  }
}

if (require.main === module) void main();
