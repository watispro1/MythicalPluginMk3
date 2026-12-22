/**
 * The docs site's code has to work against the real API:
 * - the plugin starter generator (docs/assets/generator.js) produces files that
 *   type-check in TypeScript, ESM and CommonJS and pass the framework's checks;
 * - every code block marked data-check in docs/*.html type-checks.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { join } from "node:path";
import ts from "typescript";
import * as framework from "../src";

const root = join(__dirname, "..");
const requireHere = createRequire(__filename);

interface GeneratorOptions {
  name: string;
  description?: string;
  commands: { name: string; description: string }[];
  cooldownSeconds?: number | string;
  cooldownScope?: string;
  level?: string;
  guildOnly?: boolean;
  button?: boolean;
  fields?: { key: string; type: string; default?: unknown; choices?: string }[];
  language: "ts" | "esm" | "cjs";
  version?: string;
  timer?: boolean;
}
interface Generator {
  generate(options: GeneratorOptions): string;
  testFile(options: GeneratorOptions): string;
  testFileName(options: GeneratorOptions): string;
  validate(options: Partial<GeneratorOptions>): string[];
  fileName(options: GeneratorOptions): string;
  usage(options: GeneratorOptions): string;
}
const generator = requireHere("../docs/assets/generator.js") as Generator;

const full = (language: GeneratorOptions["language"]): GeneratorOptions => ({
  name: "starter-kit",
  description: "A generated starter",
  commands: [
    { name: "hello", description: "Say hello" },
    { name: "server-stats", description: "Show stats" },
  ],
  cooldownSeconds: 2.5,
  cooldownScope: "guild",
  level: "moderator",
  guildOnly: true,
  button: true,
  fields: [
    { key: "greeting", type: "string", default: "Hi" },
    { key: "maxItems", type: "number", default: "10" },
    { key: "enabled", type: "boolean", default: true },
    { key: "mode", type: "choice", choices: "quiet, loud", default: "loud" },
    { key: "logChannel", type: "snowflake", default: "" },
  ],
  language,
});
const minimal = (language: GeneratorOptions["language"]): GeneratorOptions => ({
  name: "ping",
  commands: [{ name: "ping", description: "Pong" }],
  language,
});

/** Type-check files with the package mapped to src/, as a bot depending on it would see it. */
function typeCheck(files: string[], options: Record<string, unknown>): string[] {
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
          mythicalpluginmk3: ["./src/index.ts"],
          "mythicalpluginmk3/ui": ["./src/ui.ts"],
          "mythicalpluginmk3/scheduler": ["./src/scheduler.ts"],
          "mythicalpluginmk3/testing": ["./src/testing.ts"],
          "mythicalpluginmk3/observability": ["./src/observability.ts"],
          "mythicalpluginmk3/storage/mongo": ["./src/storage/mongo.ts"],
          "mythicalpluginmk3/storage/postgres": ["./src/storage/postgres.ts"],
          "mythicalpluginmk3/storage/redis": ["./src/storage/redis.ts"],
          "mythicalpluginmk3/storage/sqlite": ["./src/storage/sqlite.ts"],
        },
        ...options,
      },
      files,
    },
    ts.sys,
    root,
  );
  assert.deepEqual(parsed.errors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n")), []);
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  return ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.file && files.some((f) => d.file!.fileName.endsWith(f.replace(/^\.\//, ""))))
    .map((d) => `${d.file!.fileName.slice(root.length)}:${d.file!.getLineAndCharacterOfPosition(d.start ?? 0).line + 1}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`);
}

// Inside the repository, so discord.js resolves from node_modules.
const work = join(root, "node_modules", ".cache", "mpm3-docs-check");

test("the plugin starter rejects options the framework would reject", () => {
  assert.ok(generator.validate({ name: "Bad Name", commands: [] }).length >= 2);
  assert.ok(generator.validate({ ...minimal("ts"), cooldownSeconds: 8 * 24 * 3600 }).some((e) => e.startsWith("Cooldown")));
  assert.ok(generator.validate({ ...minimal("ts"), commands: [{ name: "Hello", description: "x" }] }).some((e) => e.startsWith("Command 1")));
  assert.ok(generator.validate({ ...minimal("ts"), fields: [{ key: "mode", type: "choice", choices: "a, b", default: "c" }] }).some((e) => e.includes("one of the choices")));
  assert.throws(() => generator.generate({ ...minimal("ts"), name: "" }), /Plugin name/);
  assert.equal(generator.fileName(full("ts")), "starter-kit.ts");
  assert.equal(generator.fileName(full("esm")), "starter-kit.mjs");
  assert.equal(generator.fileName(full("cjs")), "starter-kit.js");
  assert.equal(generator.testFileName(full("esm")), "starter-kit.test.mjs");
  assert.ok(generator.validate({ ...minimal("ts"), version: "1.0" }).some((e) => e.startsWith("Plugin version")));
  assert.match(generator.generate(full("cjs")), /@type \{import\("mythicalpluginmk3"\)\.Plugin\}/);
  assert.match(generator.generate(full("esm")), /@param \{import\("mythicalpluginmk3"\)\.CommandContext\} ctx/);
  assert.doesNotMatch(generator.generate(full("ts")), /@type \{import/);
});

test("generated plugin files type-check (TypeScript, ESM and CommonJS)", () => {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const rel = (f: string) => `./node_modules/.cache/mpm3-docs-check/${f}`;
  const write = (f: string, code: string) => { writeFileSync(join(work, f), code); return rel(f); };

  const tsFiles = [write("full.ts", generator.generate(full("ts"))), write("minimal.ts", generator.generate(minimal("ts")))];
  assert.deepEqual(typeCheck(tsFiles, { module: "CommonJS" }), []);

  const cjsFiles = [write("full.js", generator.generate(full("cjs"))), write("minimal.js", generator.generate(minimal("cjs")))];
  assert.deepEqual(typeCheck(cjsFiles, { module: "CommonJS", allowJs: true, checkJs: true }), []);

  const esmFiles = [write("full.mjs", generator.generate(full("esm"))), write("minimal.mjs", generator.generate(minimal("esm")))];
  assert.deepEqual(typeCheck(esmFiles, { module: "NodeNext", moduleResolution: "NodeNext", allowJs: true, checkJs: true }), []);
});

test("generated test files type-check, and the CommonJS ones pass against the built package", () => {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const rel = (f: string) => `./node_modules/.cache/mpm3-docs-check/${f}`;
  const write = (f: string, code: string) => { writeFileSync(join(work, f), code); return rel(f); };
  const ts1 = full("ts");
  const tsPlugin = write("starter-kit.ts", generator.generate(ts1));
  assert.deepEqual(typeCheck([tsPlugin, write("starter-kit.test.ts", generator.testFile(ts1))], { module: "CommonJS" }), []);
  const esm = { ...full("esm"), name: "esm-kit" };
  const esmPlugin = write("esm-kit.mjs", generator.generate(esm));
  assert.deepEqual(typeCheck([esmPlugin, write("esm-kit.test.mjs", generator.testFile(esm))], { module: "NodeNext", moduleResolution: "NodeNext", allowJs: true, checkJs: true }), []);

  // Run the CommonJS tests with node --test in a project outside the repo that installs the package (linked).
  const dir = mkdtempSync(join(tmpdir(), "mpm3-gen-"));
  try {
    mkdirSync(join(dir, "node_modules"));
    const linkType = process.platform === "win32" ? "junction" : "dir";
    symlinkSync(root, join(dir, "node_modules", "mythicalpluginmk3"), linkType);
    symlinkSync(join(root, "node_modules", "discord.js"), join(dir, "node_modules", "discord.js"), linkType);
    const files: string[] = [];
    for (const level of ["everyone", "moderator", "admin", "owner", "developer"]) {
      const o = { ...full("cjs"), name: `kit-${level}`, level, timer: level !== "admin" };
      writeFileSync(join(dir, generator.fileName(o)), generator.generate(o));
      writeFileSync(join(dir, generator.testFileName(o)), generator.testFile(o));
      files.push(generator.testFileName(o));
    }
    // Without NODE_TEST_CONTEXT, so the child reports on its own stdout instead of to this runner.
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const out = execFileSync(process.execPath, ["--test", "--test-reporter=tap", ...files], { cwd: dir, encoding: "utf8", env });
    assert.match(out, /# pass 5/);
    assert.match(out, /# fail 0/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a generated CommonJS plugin loads and passes createFramework's checks", () => {
  for (const options of [full("cjs"), minimal("cjs")]) {
    const code = generator.generate(options);
    const mod = { exports: {} as Record<string, unknown> };
    const fakeRequire = (id: string): unknown => (id === "mythicalpluginmk3" ? framework : requireHere(id));
    // Runs the generated file as CommonJS, with the package pointed at src/.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const run = new Function("require", "module", "exports", code) as (r: typeof fakeRequire, m: typeof mod, e: typeof mod.exports) => void;
    run(fakeRequire, mod, mod.exports);
    const plugin = Object.values(mod.exports)[0];
    assert.ok(framework.isPlugin(plugin), "exports a plugin");
    assert.deepEqual(framework.validatePlugin(plugin), []);
    const app = framework.createFramework({ branding: { name: "Docs Check" }, store: new framework.MemoryConfigStore(), plugins: [plugin] });
    const names = app.commandPayloads().map((p) => p.name).sort();
    assert.deepEqual(names, options.commands.map((c) => c.name).sort());
  }
});

// Names a docs snippet may use without defining them. Global, so a snippet
// that defines its own (const client = ...) simply shadows them.
const PRELUDE = `
declare const client: import("discord.js").Client;
declare const framework: import("mythicalpluginmk3").Framework;
declare const rest: import("discord.js").REST;
declare const appId: string;
declare const guildId: string;
declare const devGuild: string;
declare const kv: { get(key: string): Promise<string | undefined>; set(key: string, value: string): Promise<void> };
declare const options: { label: string; value: string }[];
`;

const unescape = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

test("every docs code block marked data-check type-checks", () => {
  mkdirSync(work, { recursive: true });
  writeFileSync(join(work, "prelude.d.ts"), PRELUDE);
  const dir = "./node_modules/.cache/mpm3-docs-check/";
  // data-check: TypeScript; data-check="esm" / "cjs": JavaScript checked with checkJs.
  const files: Record<"ts" | "esm" | "cjs", string[]> = { ts: [`${dir}prelude.d.ts`], esm: [], cjs: [] };
  const ext = { ts: ".ts", esm: ".mjs", cjs: ".cjs" } as const;
  for (const page of readdirSync(join(root, "docs")).filter((f) => f.endsWith(".html"))) {
    const html = readFileSync(join(root, "docs", page), "utf8");
    let n = 0;
    for (const m of html.matchAll(/<pre[^>]*\bdata-check(?:="(esm|cjs)")?[^>]*>\s*<code[^>]*>([\s\S]*?)<\/code><\/pre>/g)) {
      const kind = (m[1] as "esm" | "cjs" | undefined) ?? "ts";
      const code = unescape(m[2]!);
      const name = `${page.replace(/\.html$/, "")}-${++n}${ext[kind]}`;
      writeFileSync(join(work, name), kind === "ts" ? `${code}\nexport {};\n` : `${code}\n`);
      files[kind].push(dir + name);
    }
  }
  assert.ok(files.ts.length >= 16, `found ${files.ts.length - 1} TypeScript snippets`);
  assert.ok(files.esm.length >= 1 && files.cjs.length >= 1, "found the JavaScript quick starts");
  assert.deepEqual(typeCheck(files.ts, { module: "ESNext", moduleResolution: "Bundler" }), []);
  // ESM is checked with bundler resolution: under NodeNext, discord.js gives an ES module
  // its .d.mts types while this package's CommonJS types see its .d.ts (see the FAQ).
  assert.deepEqual(typeCheck(files.esm, { module: "ESNext", moduleResolution: "Bundler", allowJs: true, checkJs: true }), []);
  assert.deepEqual(typeCheck(files.cjs, { module: "NodeNext", moduleResolution: "NodeNext", allowJs: true, checkJs: true }), []);
});
