/** The version is written in several files; they must all say the same as package.json. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FRAMEWORK_VERSION } from "../src";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const pkg = JSON.parse(read("package.json")) as { version: string };
const version = pkg.version;

test("FRAMEWORK_VERSION is package.json's version", () => {
  assert.equal(FRAMEWORK_VERSION, version);
});

test("package-lock.json has package.json's version in both places", () => {
  const lock = JSON.parse(read("package-lock.json")) as { version: string; packages: Record<string, { version?: string }> };
  assert.equal(lock.version, version);
  assert.equal(lock.packages[""]?.version, version);
});

test("the docs site badge and install line match package.json", () => {
  const html = read("docs/index.html");
  const badge = /<span class="badge">v([^<]+)<\/span>/.exec(html);
  assert.equal(badge?.[1], version, "docs/index.html badge");
  const installs = [...html.matchAll(/MythicalPluginMk3#v(\d+\.\d+\.\d+)/g)].map((m) => m[1]);
  assert.ok(installs.length > 0, "docs/index.html has an install line");
  for (const tag of installs) assert.equal(tag, version, "docs/index.html install tag");
});

test("the README status line and install tags match package.json", () => {
  const readme = read("README.md");
  assert.equal(/^Status: (\d+\.\d+\.\d+)\./m.exec(readme)?.[1], version, "README status line");
  const tags = [...readme.matchAll(/MythicalPluginMk3#v(\d+\.\d+\.\d+)/g)].map((m) => m[1]);
  assert.ok(tags.length >= 2, "README shows the npm install and the package.json form");
  for (const tag of tags) assert.equal(tag, version, "README install tag");
});

test("the example bot depends on the current tag and the changelog opens with this version", () => {
  const example = JSON.parse(read("examples/basic-bot/package.json")) as { dependencies: Record<string, string> };
  assert.equal(example.dependencies.mythicalpluginmk3, `github:watispro1/MythicalPluginMk3#v${version}`);
  const first = /^## (\d+\.\d+\.\d+) \(\d{4}-\d{2}-\d{2}\)$/m.exec(read("CHANGELOG.md"));
  assert.equal(first?.[1], version, "newest CHANGELOG entry");
});
