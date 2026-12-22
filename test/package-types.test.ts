/**
 * The built package (dist/, through package.json "exports") as a bot sees it
 * after `npm install`: a NodeNext ES module and a NodeNext CommonJS module
 * both type-check against it, including framework.attach(client) with a
 * discord.js Client, and both load it at runtime and get the same instance.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";

const root = join(__dirname, "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { name: string; version: string };

const CONSUMER = `
import { Client, GatewayIntentBits, type ClientEvents } from "discord.js";
import { createFramework, definePlugin, field, MemoryConfigStore, satisfies, type Framework, type FrameworkHealth } from "${pkg.name}";
import { confirmButtons, defineModal, paginateItems } from "${pkg.name}/ui";
import { createConcurrencyLimiter, createScheduler, createTokenBucket } from "${pkg.name}/scheduler";
import { createTestHarness, mockCommand, type TestHarness } from "${pkg.name}/testing";
import { createObservabilityHandler, createObservabilityServer, metricsToPrometheus, type ObservabilityServer } from "${pkg.name}/observability";
import { MongoConfigStore, type MongoConfigCollection } from "${pkg.name}/storage/mongo";
import { PostgresConfigStore, ensurePostgresSchema, type PostgresClient } from "${pkg.name}/storage/postgres";
import { RedisConfigStore, type RedisHashClient } from "${pkg.name}/storage/redis";
import { SqliteConfigStore, type SqliteDatabase } from "${pkg.name}/storage/sqlite";

const greet = definePlugin({
  name: "greet",
  version: "1.0.0",
  config: { greeting: field.string("Hi") },
  commands: [{ name: "hello", description: "Say hello", run: async (ctx) => void (await ctx.interaction.reply(ctx.config.greeting)) }],
  onLoad(ctx) {
    ctx.on("guildCreate", (guild) => ctx.log.info(guild.id));
    ctx.setInterval(() => undefined, 60_000);
  },
});
const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const framework: Framework = createFramework({ branding: { name: "Bot" }, store: new MemoryConfigStore(), plugins: [greet] });
framework.attach(client, { interactions: true });
client.once("clientReady", (c) => void framework.ready(c));
const health: FrameworkHealth = framework.health();
const ok: boolean = satisfies("1.2.0", "^1.0.0") && health.ok;
const event: keyof ClientEvents = "guildCreate";
void confirmButtons; void defineModal; void paginateItems; void createScheduler; void createConcurrencyLimiter; void createTokenBucket;
async function harness(): Promise<TestHarness> {
  const h = await createTestHarness({ plugins: [greet] });
  await h.command("hello");
  mockCommand("hello");
  return h;
}
async function observe(): Promise<ObservabilityServer> {
  const text: string = metricsToPrometheus(framework.metrics());
  createObservabilityHandler({ framework });
  const server = await createObservabilityServer({ framework, host: "127.0.0.1", port: 0 });
  void text;
  return server;
}
async function stores(mongo: MongoConfigCollection, sqlite: SqliteDatabase, redis: RedisHashClient, pg: PostgresClient): Promise<void> {
  new MongoConfigStore(mongo);
  new SqliteConfigStore(sqlite);
  new RedisConfigStore(redis);
  await ensurePostgresSchema(pg);
  new PostgresConfigStore(pg, { table: "bot_config" });
}
export { ok, event, harness, observe, stores };
`;

function typeCheck(dir: string, file: string): string[] {
  const program = ts.createProgram([join(dir, file)], {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
    strict: true,
    noEmit: true,
    skipLibCheck: false,
    types: ["node"],
    typeRoots: [join(dir, "node_modules", "@types")],
  });
  return ts
    .getPreEmitDiagnostics(program)
    .filter((d) => !d.file || d.file.fileName.startsWith(dir) || d.file.fileName.includes(`${root}/dist/`))
    .map((d) => `${d.file ? `${d.file.fileName.replace(dir, "")}: ` : ""}${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`);
}

/** A throwaway bot project outside the repository, with the package linked in like an install. */
function consumerDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "mpm3-consumer-"));
  mkdirSync(join(dir, "node_modules", "@types"), { recursive: true });
  const linkType = process.platform === "win32" ? "junction" : "dir";
  symlinkSync(root, join(dir, "node_modules", pkg.name), linkType);
  symlinkSync(join(root, "node_modules", "discord.js"), join(dir, "node_modules", "discord.js"), linkType);
  symlinkSync(join(root, "node_modules", "@types", "node"), join(dir, "node_modules", "@types", "node"), linkType);
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "consumer", private: true }));
  return dir;
}

test("an ES module bot type-checks against the package under NodeNext, attach(client) included", () => {
  const dir = consumerDir();
  try {
    writeFileSync(join(dir, "bot.mts"), CONSUMER);
    assert.deepEqual(typeCheck(dir, "bot.mts"), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a CommonJS bot type-checks against the package under NodeNext", () => {
  const dir = consumerDir();
  try {
    writeFileSync(join(dir, "bot.cts"), CONSUMER);
    assert.deepEqual(typeCheck(dir, "bot.cts"), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("import and require load the same package instance, testing subpath included", () => {
  const dir = consumerDir();
  try {
    writeFileSync(
      join(dir, "run.mjs"),
      `import * as esm from "${pkg.name}";
import { createRequire } from "node:module";
import { createTestHarness } from "${pkg.name}/testing";
import { metricsToPrometheus } from "${pkg.name}/observability";
const cjs = createRequire(import.meta.url)("${pkg.name}");
if (esm.createFramework !== cjs.createFramework || esm.Framework !== cjs.Framework) throw new Error("two instances");
for (const removed of ["MongoConfigStore", "replyAndFollowUp", "shardInfo", "isPrimaryShard", "createScheduler", "defineModal"]) {
  if (removed in esm) throw new Error("expected " + removed + " to be absent from root");
}
const obsCjs = createRequire(import.meta.url)("${pkg.name}/observability");
if (metricsToPrometheus !== obsCjs.metricsToPrometheus) throw new Error("two observability instances");
for (const sub of ["ui", "scheduler", "storage/mongo", "storage/postgres", "storage/redis", "storage/sqlite"]) {
  const esmSub = await import("${pkg.name}/" + sub);
  const cjsSub = createRequire(import.meta.url)("${pkg.name}/" + sub);
  for (const name of Object.keys(cjsSub)) {
    if (esmSub[name] !== cjsSub[name]) throw new Error("two instances of " + sub + ":" + name);
  }
  if (Object.keys(esmSub).length !== Object.keys(cjsSub).length) throw new Error("export mismatch in " + sub);
}
const plugin = esm.definePlugin({ name: "ping", commands: [{ name: "ping", description: "Pong", run: async (ctx) => void (await ctx.interaction.reply("pong")) }] });
const h = await createTestHarness({ plugins: [plugin] });
const res = await h.command("ping");
await h.dispose();
console.log(JSON.stringify({ version: esm.FRAMEWORK_VERSION, reply: res.lastReply, names: Object.keys(esm).length === Object.keys(cjs).filter((k) => k !== "__esModule").length, metrics: metricsToPrometheus({ totalRuns: 0, totalErrors: 0, handlers: [] }).includes("runs_total 0") }));
`,
    );
    const out = JSON.parse(execFileSync(process.execPath, [join(dir, "run.mjs")], { cwd: dir, encoding: "utf8" })) as { version: string; reply: string; names: boolean; metrics: boolean };
    assert.deepEqual(out, { version: pkg.version, reply: "pong", names: true, metrics: true });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
