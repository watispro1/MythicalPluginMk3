/** The `mythical` CLI: init, create-plugin and validate, run as a child process. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import ts from "typescript";
import { generatePluginSource, generatePluginTestSource, pluginFileName } from "../src/pluginTemplate";

const root = join(__dirname, "..");
// The built CLI, the same file package.json "bin" points at (dist/ is committed).
const cli = join(root, "dist", "cli.js");

function runCli(args: string[], cwd: string): { status: number | null; stdout: string; stderr: string } {
  return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" });
}

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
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

test("mythical --help and --version work", () => {
  const help = runCli(["--help"], root);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: mythical <command>/);
  assert.match(help.stdout, /create-plugin/);
  const version = runCli(["--version"], root);
  assert.equal(version.status, 0);
  assert.equal(version.stdout.trim(), JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version as string);
});

test("mythical init creates a bot project that type-checks", () => {
  const dir = tempDir("mpm3-cli-init-");
  try {
    const botDir = join(dir, "my-bot");
    const res = runCli(["init", "my-bot", "--name", "My Bot"], dir);
    assert.equal(res.status, 0, res.stderr);
    for (const file of ["package.json", "tsconfig.json", ".env.example", ".gitignore", "src/index.ts", "src/commands/ping.ts", "src/plugins/example.ts"]) {
      assert.ok(existsSync(join(botDir, file)), `missing ${file}`);
    }
    const pkg = JSON.parse(readFileSync(join(botDir, "package.json"), "utf8")) as { name: string; dependencies: Record<string, string>; private: boolean };
    assert.equal(pkg.name, "my-bot");
    assert.equal(pkg.private, true);
    const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version as string;
    assert.equal(pkg.dependencies["mythicalpluginmk3"], `^${version}`);
    const tsconfig = JSON.parse(readFileSync(join(botDir, "tsconfig.json"), "utf8")) as { compilerOptions: Record<string, unknown> };
    assert.equal(tsconfig.compilerOptions["allowJs"], true, "the scaffold accepts JavaScript plugins");
    assert.equal(tsconfig.compilerOptions["checkJs"], true, "the scaffold type-checks JavaScript plugins");
    const index = readFileSync(join(botDir, "src/index.ts"), "utf8");
    assert.match(index, /branding: \{ name: "My Bot"/);
    assert.match(index, /customIdPrefix: "mybot"/);
    assert.match(index, /app: \{ commands: \[pingCommand\] \}/);

    // Type-check in the repository so discord.js resolves from node_modules.
    const checkDir = join(root, "node_modules", ".cache", `mpm3-cli-init-${process.pid}`);
    rmSync(checkDir, { recursive: true, force: true });
    mkdirSync(join(checkDir, "plugins"), { recursive: true });
    mkdirSync(join(checkDir, "commands"), { recursive: true });
    writeFileSync(join(checkDir, "index.ts"), index);
    writeFileSync(join(checkDir, "commands", "ping.ts"), readFileSync(join(botDir, "src/commands/ping.ts"), "utf8"));
    writeFileSync(join(checkDir, "plugins", "example.ts"), readFileSync(join(botDir, "src/plugins/example.ts"), "utf8"));
    const errors = typeCheck(
      [relative(checkDir, join(checkDir, "index.ts")), relative(checkDir, join(checkDir, "commands", "ping.ts")), relative(checkDir, join(checkDir, "plugins", "example.ts"))],
      checkDir,
      { module: "CommonJS" },
    );
    rmSync(checkDir, { recursive: true, force: true });
    assert.deepEqual(errors, []);

    // A folder that is not empty needs --force; files already there are not replaced without it.
    writeFileSync(join(botDir, "extra.txt"), "keep");
    const again = runCli(["init", "my-bot"], dir);
    assert.equal(again.status, 1);
    assert.match(again.stderr, /not empty/);
    const forced = runCli(["init", "my-bot", "--force"], dir);
    assert.equal(forced.status, 0, forced.stderr);
    assert.ok(existsSync(join(botDir, "extra.txt")));

    // init in the current folder does not tell the user to cd into ".".
    const empty = tempDir("mpm3-cli-init-dot-");
    try {
      const here = runCli(["init"], empty);
      assert.equal(here.status, 0, here.stderr);
      assert.match(here.stdout, /Next: npm install/);
      assert.ok(existsSync(join(empty, "package.json")));
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mythical create-plugin writes TypeScript, ESM and CommonJS plugins that validate", () => {
  const dir = tempDir("mpm3-cli-plugin-");
  try {
    mkdirSync(join(dir, "node_modules"), { recursive: true });
    symlinkSync(root, join(dir, "node_modules", "mythicalpluginmk3"), process.platform === "win32" ? "junction" : "dir");
    const ts = runCli(["create-plugin", "greet-user", "--dir", "plugins", "--test"], dir);
    assert.equal(ts.status, 0, ts.stderr);
    const tsFile = join(dir, "plugins", "greet-user.ts");
    const tsTest = join(dir, "plugins", "greet-user.test.ts");
    assert.ok(existsSync(tsFile) && existsSync(tsTest));
    assert.match(readFileSync(tsFile, "utf8"), /export const greetUserPlugin = definePlugin\(/);

    const esm = runCli(["create-plugin", "esm-kit", "--dir", "plugins", "--esm"], dir);
    assert.equal(esm.status, 0, esm.stderr);
    assert.ok(existsSync(join(dir, "plugins", "esm-kit.mjs")));
    const cjs = runCli(["create-plugin", "cjs-kit", "--dir", "plugins", "--cjs"], dir);
    assert.equal(cjs.status, 0, cjs.stderr);
    const cjsSource = readFileSync(join(dir, "plugins", "cjs-kit.js"), "utf8");
    const esmSource = readFileSync(join(dir, "plugins", "esm-kit.mjs"), "utf8");
    assert.match(cjsSource, /require\("mythicalpluginmk3"\)/);
    for (const source of [cjsSource, esmSource]) {
      assert.match(source, /@type \{import\("mythicalpluginmk3"\)\.Plugin\}/);
      assert.match(source, /@param \{import\("mythicalpluginmk3"\)\.CommandContext\} ctx/);
    }

    for (const args of [["validate", tsFile], ["validate", join(dir, "plugins", "cjs-kit.js")], ["validate", join(dir, "plugins", "esm-kit.mjs")]]) {
      const check = runCli(args, dir);
      assert.equal(check.status, 0, check.stderr);
      assert.match(check.stdout, /Valid: 1 plugin/);
    }

    // The generated TypeScript test actually runs with node --test.
    const env = { ...process.env };
    delete env["NODE_TEST_CONTEXT"];
    const ran = spawnSync(process.execPath, ["--test", "plugins/greet-user.test.ts"], { cwd: dir, encoding: "utf8", env });
    assert.equal(ran.status, 0, `${ran.stdout}\n${ran.stderr}`);
    assert.match(ran.stdout, /pass 1/);

    // Existing files are never overwritten.
    const clash = runCli(["create-plugin", "greet-user", "--dir", "plugins"], dir);
    assert.equal(clash.status, 1);
    assert.match(clash.stderr, /refusing to overwrite/);

    // Bad names are rejected with the framework's own rule.
    const bad = runCli(["create-plugin", "Bad Name"], dir);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /Plugin name/);

    // The generated test type-checks too.
    const checkDir = join(root, "node_modules", ".cache", `mpm3-cli-plugin-${process.pid}`);
    rmSync(checkDir, { recursive: true, force: true });
    mkdirSync(checkDir, { recursive: true });
    writeFileSync(join(checkDir, "greet-user.ts"), readFileSync(tsFile, "utf8"));
    writeFileSync(join(checkDir, "greet-user.test.ts"), readFileSync(tsTest, "utf8"));
    const errors = typeCheck(["./greet-user.ts", "./greet-user.test.ts"], checkDir, { module: "CommonJS", rewriteRelativeImportExtensions: true });
    rmSync(checkDir, { recursive: true, force: true });
    assert.deepEqual(errors, []);

    // JavaScript plugins type-check under strict checkJs, as the scaffold's tsconfig enables.
    const jsDir = join(root, "node_modules", ".cache", `mpm3-cli-plugin-js-${process.pid}`);
    rmSync(jsDir, { recursive: true, force: true });
    mkdirSync(jsDir, { recursive: true });
    writeFileSync(join(jsDir, "cjs-kit.js"), cjsSource);
    writeFileSync(join(jsDir, "esm-kit.mjs"), esmSource);
    const cjsErrors = typeCheck(["./cjs-kit.js"], jsDir, { module: "CommonJS", allowJs: true, checkJs: true });
    const esmErrors = typeCheck(["./esm-kit.mjs"], jsDir, { module: "NodeNext", moduleResolution: "NodeNext", allowJs: true, checkJs: true });
    rmSync(jsDir, { recursive: true, force: true });
    assert.deepEqual(cjsErrors, []);
    assert.deepEqual(esmErrors, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mythical validate finds mythical.config.ts and reports every problem at once", () => {
  const dir = tempDir("mpm3-cli-validate-");
  const emptyDir = tempDir("mpm3-cli-empty-");
  try {
    // Make the package importable from the temp project, as after npm install.
    mkdirSync(join(dir, "node_modules"), { recursive: true });
    symlinkSync(root, join(dir, "node_modules", "mythicalpluginmk3"), process.platform === "win32" ? "junction" : "dir");
    const good = `import { definePlugin } from "mythicalpluginmk3";
export const alpha = definePlugin({ name: "alpha", commands: [{ name: "alpha", description: "Alpha command", async run(ctx) { await ctx.interaction.reply("alpha"); } }] });
export const beta = definePlugin({ name: "beta", dependsOn: ["alpha"], commands: [{ name: "beta", description: "Beta command", async run(ctx) { await ctx.interaction.reply("beta"); } }] });
export const plugins = [alpha, beta];
`;
    writeFileSync(join(dir, "mythical.config.ts"), good);
    const ok = runCli(["validate"], dir);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /Valid: 2 plugins \(alpha, beta\)/);

    const bad = `import { definePlugin } from "mythicalpluginmk3";
export default definePlugin({
  name: "Bad Name",
  commands: [{ name: "Bad Name", description: "", async run(ctx) { await ctx.interaction.reply("x"); } }],
});
`;
    writeFileSync(join(dir, "bad-plugin.ts"), bad);
    const failed = runCli(["validate", join(dir, "bad-plugin.ts")], dir);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /plugin Bad Name: name must start with a letter/);
    assert.match(failed.stderr, /description must be 1-100 characters/);

    const dupA = `import { definePlugin } from "mythicalpluginmk3";
export const one = definePlugin({ name: "one", commands: [{ name: "same", description: "One", async run(ctx) { await ctx.interaction.reply("1"); } }] });
`;
    const dupB = `import { definePlugin } from "mythicalpluginmk3";
export const two = definePlugin({ name: "two", commands: [{ name: "same", description: "Two", async run(ctx) { await ctx.interaction.reply("2"); } }] });
`;
    writeFileSync(join(dir, "one.ts"), dupA);
    writeFileSync(join(dir, "two.ts"), dupB);
    const duplicate = runCli(["validate", join(dir, "one.ts"), join(dir, "two.ts")], dir);
    assert.equal(duplicate.status, 1);
    assert.match(duplicate.stderr, /\/same is defined by both plugin one and plugin two/);

    const missing = runCli(["validate", join(dir, "nope.ts")], dir);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /file not found/);

    const empty = runCli(["validate"], emptyDir);
    assert.equal(empty.status, 1);
    assert.match(empty.stderr, /no plugin files given/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(emptyDir, { recursive: true, force: true });
  }
});

test("generated plugin templates reject bad options and match their file names", () => {
  assert.throws(() => generatePluginSource({ name: "Bad Name" }), /Plugin name/);
  assert.throws(() => generatePluginTestSource({ name: "ok", version: "1.0" }), /Plugin version/);
  assert.equal(pluginFileName("ok", "ts"), "ok.ts");
  assert.equal(pluginFileName("ok", "esm"), "ok.mjs");
  assert.equal(pluginFileName("ok", "cjs"), "ok.js");
});
