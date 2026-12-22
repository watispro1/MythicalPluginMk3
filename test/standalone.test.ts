/** Standalone app handlers (no plugin needed): commands, context menus, components, events, config and CLI templates. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import ts from "typescript";
import {
  APP_NAME,
  DefinitionError,
  MemoryConfigStore,
  createFramework,
  defineApp,
  defineCommand,
  defineComponent,
  defineContextMenu,
  defineEvents,
  definePlugin,
  field,
  isCommandDefinition,
  isEventsDefinition,
} from "../src";
import { createTestHarness } from "../src/testing";
import { generateHandlerSource, generateHandlerTestSource, handlerFileName, handlerTestFileName } from "../src/handlerTemplate";

const root = join(__dirname, "..");
const cli = join(root, "dist", "cli.js");

function runCli(args: string[], cwd: string): { status: number | null; stdout: string; stderr: string } {
  return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" });
}

/** Type-check files with the package mapped to src/, like a bot that installed it. */
function typeCheck(files: string[], dir: string, options: Record<string, unknown>): string[] {
  const parsed = ts.parseJsonConfigFileContent(
    {
      compilerOptions: {
        strict: true,
        noUncheckedIndexedAccess: true,
        skipLibCheck: true,
        noEmit: true,
        esModuleInterop: true,
        target: "ES2022",
        types: ["node"],
        paths: {
          mythicalpluginmk3: [join(root, "src", "index.ts")],
          "mythicalpluginmk3/testing": [join(root, "src", "testing.ts")],
        },
        ...options,
      },
      files,
    },
    ts.sys,
    dir,
  );
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  return ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.file && files.some((f) => d.file!.fileName.endsWith(f.replace(/^\.\//, ""))))
    .map((d) => `${d.file!.fileName.slice(dir.length)}:${d.file!.getLineAndCharacterOfPosition(d.start ?? 0).line + 1}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`);
}

test("app commands, components, context menus, events and config work without a plugin", async () => {
  const config = { greeting: field.string("Hi"), max: field.integer(3) };
  const hello = defineCommand<typeof config>({
    name: "hello",
    description: "Say hello",
    async run(ctx) {
      await ctx.interaction.reply(`${ctx.config.greeting} ${ctx.config.max}`);
    },
  });
  const again = defineComponent<typeof config>({
    name: "again",
    version: 1,
    async run(ctx) {
      await ctx.replyPrivately(`again ${ctx.config.greeting}`);
    },
  });
  const inspect = defineContextMenu<typeof config>({
    name: "Inspect",
    kind: "user",
    async run(ctx) {
      await ctx.replyPrivately(`inspect ${ctx.config.greeting}`);
    },
  });
  const events = defineEvents<typeof config>({
    async guildCreate(ctx, guild) {
      const values = await ctx.config(guild.id);
      ctx.log.info(`joined ${guild.id} ${values.greeting}`);
    },
  });
  assert.equal(isCommandDefinition(hello), true);
  assert.equal(isCommandDefinition({ name: "x" }), false);
  assert.equal(isEventsDefinition(events), true);

  const h = await createTestHarness({ app: { config, commands: [hello], components: [again], contextMenus: [inspect], events } });
  try {
    const res = await h.command("hello");
    assert.equal(res.lastReply, "Hi 3");
    const press = await h.press(h.framework.customId(APP_NAME, "again"));
    assert.equal(press.lastReply, "again Hi");
    const menu = await h.userMenu("Inspect");
    assert.equal(menu.lastReply, "inspect Hi");
    await h.emit("guildCreate", { id: "123456789012345678" } as never);
    assert.ok(h.logs.some((line) => line.message.includes("joined 123456789012345678 Hi")));
    assert.deepEqual(h.framework.commandPayloads().map((p) => p.name), ["hello"]);
    assert.equal(h.framework.health().ok, true);
    assert.ok(h.framework.health().plugins.some((p) => p.name === APP_NAME));

    // The app's config is stored under its name, like a plugin's.
    const guildId = "123456789012345678";
    await h.framework.setPluginConfig(APP_NAME, guildId, { greeting: "Yo" });
    const changed = await h.command("hello", { guildId });
    assert.equal(changed.lastReply, "Yo 3");
  } finally {
    await h.dispose();
  }
});

test("app works with no plugins, a custom name, or next to plugins; bad names are refused", async () => {
  const app = defineApp({
    name: "core",
    commands: [defineCommand({ name: "only", description: "Only command", async run(ctx) { await ctx.interaction.reply("only"); } })],
  });
  const h = await createTestHarness({ app });
  try {
    const res = await h.command("only");
    assert.equal(res.lastReply, "only");
    assert.equal(h.framework.health().plugins[0]?.name, "core");
    await h.framework.setPluginConfig("core", "123456789012345678", {});
  } finally {
    await h.dispose();
  }

  const greet = definePlugin({
    name: "greet",
    commands: [defineCommand({ name: "hi", description: "Hi", async run(ctx) { await ctx.interaction.reply("hi"); } })],
  });
  const both = await createTestHarness({
    plugins: [greet],
    app: { commands: [defineCommand({ name: "bye", description: "Bye", async run(ctx) { await ctx.interaction.reply("bye"); } })] },
  });
  try {
    assert.deepEqual((await both.command("hi")).lastReply, "hi");
    assert.deepEqual((await both.command("bye")).lastReply, "bye");
  } finally {
    await both.dispose();
  }

  assert.throws(
    () => createFramework({ branding: { name: "B" }, store: new MemoryConfigStore(), plugins: [definePlugin({ name: "app" })], app: { commands: [] } }),
    (error: unknown) => error instanceof DefinitionError && /also used by a plugin/.test(error.message),
  );
  assert.throws(
    () => createFramework({ branding: { name: "B" }, store: new MemoryConfigStore(), app: "nope" as never }),
    (error: unknown) => error instanceof DefinitionError && /app: must be an object/.test(error.message),
  );
  assert.throws(
    () => createFramework({ branding: { name: "B" }, store: new MemoryConfigStore(), app: { commands: [{ name: "Bad Name", description: "", run: async () => undefined }] } }),
    /name must be 1-32 lowercase/,
  );
});

test("mythical create-command, create-component, create-context-menu and create-event write working standalone handlers", () => {
  const dir = mkdtempSync(join(tmpdir(), "mpm3-standalone-"));
  try {
    mkdirSync(join(dir, "node_modules"), { recursive: true });
    symlinkSync(root, join(dir, "node_modules", "mythicalpluginmk3"), process.platform === "win32" ? "junction" : "dir");

    const created: { kind: string; name: string; file: string; test: string; source: string; testSource: string }[] = [];
    for (const [kind, name] of [["command", "ping"], ["component", "confirm"], ["context-menu", "inspect-user"], ["event", "guildMemberAdd"]] as const) {
      const res = runCli([`create-${kind}`, name, "--dir", kind, "--test"], dir);
      assert.equal(res.status, 0, res.stderr);
      const options = { kind, name, language: "ts" as const };
      const file = join(dir, kind, handlerFileName(options));
      const testFile = join(dir, kind, handlerTestFileName(options));
      assert.ok(existsSync(file) && existsSync(testFile), `missing files for ${kind}`);
      const check = runCli(["validate", file], dir);
      assert.equal(check.status, 0, check.stderr);
      assert.match(check.stdout, /Valid: 1 plugin \(app\)/);
      created.push({ kind, name, file, test: testFile, source: readFileSync(file, "utf8"), testSource: readFileSync(testFile, "utf8") });
    }

    // The generated tests pass with node --test.
    const env = { ...process.env };
    delete env["NODE_TEST_CONTEXT"];
    const ran = spawnSync(process.execPath, ["--test", ...created.map((c) => relative(dir, c.test))], { cwd: dir, encoding: "utf8", env });
    assert.equal(ran.status, 0, `${ran.stdout}\n${ran.stderr}`);
    assert.match(ran.stdout, /pass 4/);
    assert.match(ran.stdout, /fail 0/);

    // All four files and their tests type-check.
    const checkDir = join(root, "node_modules", ".cache", `mpm3-standalone-${process.pid}`);
    rmSync(checkDir, { recursive: true, force: true });
    mkdirSync(checkDir, { recursive: true });
    const files: string[] = [];
    for (const item of created) {
      const sourceName = basename(item.file);
      const testName = basename(item.test);
      writeFileSync(join(checkDir, sourceName), item.source);
      writeFileSync(join(checkDir, testName), item.testSource);
      files.push(`./${sourceName}`, `./${testName}`);
    }
    const errors = typeCheck(files, checkDir, { module: "CommonJS", rewriteRelativeImportExtensions: true });
    rmSync(checkDir, { recursive: true, force: true });
    assert.deepEqual(errors, []);

    // ESM and CommonJS variants validate and type-check with checkJs.
    const cjs = runCli(["create-command", "cjs-ping", "--dir", "js", "--cjs", "--test"], dir);
    assert.equal(cjs.status, 0, cjs.stderr);
    const esm = runCli(["create-component", "esm-ok", "--dir", "js", "--esm"], dir);
    assert.equal(esm.status, 0, esm.stderr);
    for (const file of [join(dir, "js", "cjs-ping.js"), join(dir, "js", "esm-ok.mjs")]) {
      const check = runCli(["validate", file], dir);
      assert.equal(check.status, 0, check.stderr);
      assert.match(check.stdout, /Valid: 1 plugin \(app\)/);
    }
    const cjsSource = readFileSync(join(dir, "js", "cjs-ping.js"), "utf8");
    const esmSource = readFileSync(join(dir, "js", "esm-ok.mjs"), "utf8");
    assert.match(cjsSource, /require\("mythicalpluginmk3"\)/);
    assert.match(esmSource, /@type \{import\("mythicalpluginmk3"\)\.ComponentDefinition\}/);
    const jsDir = join(root, "node_modules", ".cache", `mpm3-standalone-js-${process.pid}`);
    rmSync(jsDir, { recursive: true, force: true });
    mkdirSync(jsDir, { recursive: true });
    writeFileSync(join(jsDir, "cjs-ping.js"), cjsSource);
    writeFileSync(join(jsDir, "esm-ok.mjs"), esmSource);
    assert.deepEqual(typeCheck(["./cjs-ping.js"], jsDir, { module: "CommonJS", allowJs: true, checkJs: true }), []);
    assert.deepEqual(typeCheck(["./esm-ok.mjs"], jsDir, { module: "NodeNext", moduleResolution: "NodeNext", allowJs: true, checkJs: true }), []);
    rmSync(jsDir, { recursive: true, force: true });

    // Bad names and missing names fail with the same rules the framework uses.
    const bad = runCli(["create-command", "Bad Name"], dir);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /Command name/);
    const badEvent = runCli(["create-event", "bad-event"], dir);
    assert.equal(badEvent.status, 1);
    assert.match(badEvent.stderr, /Event name/);

    // mythica.config with standalone exports validates the app too.
    writeFileSync(
      join(dir, "mythical.config.ts"),
      `import { defineCommand } from "mythicalpluginmk3";\nexport const plugins = [];\nexport const commands = [defineCommand({ name: "core", description: "Core", async run(ctx) { await ctx.interaction.reply("ok"); } })];\n`,
    );
    const fromConfig = runCli(["validate"], dir);
    assert.equal(fromConfig.status, 0, fromConfig.stderr);
    assert.match(fromConfig.stdout, /Valid: 1 plugin \(app\)/);

    const badStandalone = join(dir, "bad-standalone.ts");
    writeFileSync(badStandalone, `import { defineCommand } from "mythicalpluginmk3";\nexport const bad = defineCommand({ name: "Bad Name", description: "", async run() {} });\n`);
    const failed = runCli(["validate", badStandalone], dir);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /name must be 1-32 lowercase/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("handler template options are checked and file names derive from the name", () => {
  assert.throws(() => generateHandlerSource({ kind: "command", name: "Bad Name" }), /Command name/);
  assert.throws(() => generateHandlerSource({ kind: "component", name: "Bad_Name" }), /Component name/);
  assert.throws(() => generateHandlerSource({ kind: "event", name: "bad-event" }), /Event name/);
  assert.throws(() => generateHandlerSource({ kind: "command", name: "" }), /Name is required/);
  assert.equal(handlerFileName({ kind: "command", name: "greet-user", language: "esm" }), "greet-user.mjs");
  assert.equal(handlerFileName({ kind: "event", name: "guildMemberAdd", language: "cjs" }), "guild-member-add.js");
  assert.equal(handlerTestFileName({ kind: "component", name: "ok", language: "ts" }), "ok.test.ts");
  assert.match(generateHandlerSource({ kind: "event", name: "guildMemberAdd", language: "cjs" }), /require\("mythicalpluginmk3"\)/);
  assert.doesNotMatch(generateHandlerSource({ kind: "command", name: "ping", language: "ts" }), /@type \{import/);
  assert.match(generateHandlerTestSource({ kind: "component", name: "ok" }), /createTestHarness\(\{ app: \{ components: \[okButton\] \} \}\)/);
});
