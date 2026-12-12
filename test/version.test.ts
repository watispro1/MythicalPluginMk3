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

const NPM_INSTALL = "npm install mythicalpluginmk3 discord.js";

test("the docs site badge and install lines match package.json", () => {
  const html = read("docs/index.html");
  const badge = /<span class="badge">v([^<]+)<\/span>/.exec(html);
  assert.equal(badge?.[1], version, "docs/index.html badge");
  assert.ok(html.includes(NPM_INSTALL), "docs/index.html has the npm install line");
  assert.doesNotMatch(html, /github:watispro1\/MythicalPluginMk3#/, "docs/index.html still installs from a git tag");
  const ranges = [...html.matchAll(/"mythicalpluginmk3": "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(ranges.length > 0, "docs/index.html shows the package.json form");
  for (const range of ranges) assert.equal(range, `^${version}`, "docs/index.html package.json range");
});

test("the README status line and install lines match package.json", () => {
  const readme = read("README.md");
  assert.equal(/^Status: (\d+\.\d+\.\d+)\./m.exec(readme)?.[1], version, "README status line");
  assert.ok(readme.includes(NPM_INSTALL), "README has the npm install line");
  assert.match(readme, new RegExp(`"mythicalpluginmk3": "\\^${version.replace(/\./g, "\\.")}"`), "README shows the package.json form");
  assert.doesNotMatch(readme, /isn't on npm/, "README still says the package isn't on npm");
  assert.doesNotMatch(readme, /npm install[^\n]*github:/, "README still installs from a git tag");
});

test("the example bot depends on the current version and the changelog opens with this version", () => {
  const example = JSON.parse(read("examples/basic-bot/package.json")) as { dependencies: Record<string, string> };
  assert.equal(example.dependencies.mythicalpluginmk3, `^${version}`);
  const first = /^## (\d+\.\d+\.\d+) \(\d{4}-\d{2}-\d{2}\)$/m.exec(read("CHANGELOG.md"));
  assert.equal(first?.[1], version, "newest CHANGELOG entry");
});

test("the docs plugin generator targets the current version", () => {
  assert.ok(read("docs/assets/generator.js").includes(`var PACKAGE_RANGE = "^${version}";`), "docs/assets/generator.js PACKAGE_RANGE");
});
