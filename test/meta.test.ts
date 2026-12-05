import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { FRAMEWORK_NAME, FRAMEWORK_VERSION } from "../src";

const root = path.join(__dirname, "..");

function filesIn(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (["node_modules", "dist", ".git"].includes(e.name)) return [];
    return e.isDirectory() ? filesIn(path.join(dir, e.name)) : [path.join(dir, e.name)];
  });
}

test("the name and version come from package.json and the changelog has the version", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { name: string; version: string; private?: boolean; license: string };
  assert.equal(FRAMEWORK_NAME, pkg.name);
  assert.equal(FRAMEWORK_VERSION, pkg.version);
  assert.equal(pkg.private, true, "installed from git; not published to npm until that is decided");
  assert.equal(pkg.license, "MIT");
  const changelog = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
  const version = FRAMEWORK_VERSION.replace(/\./g, "\\.");
  // Headings are "## x.y.z (date)"; the oldest section uses "## [x.y.z] - date".
  assert.match(changelog, new RegExp(`^## (?:${version} \\(\\d{4}-\\d{2}-\\d{2}\\)|\\[${version}\\] - \\d{4}-\\d{2}-\\d{2})$`, "m"));
  assert.doesNotMatch(changelog, /^## .*unreleased/im, "every section is dated");
});

test("source files stay short and never spell out the package name", () => {
  for (const file of filesIn(path.join(root, "src"))) {
    const text = fs.readFileSync(file, "utf8");
    const lines = text.split("\n").length;
    assert.ok(lines < 400, `${file} has ${lines} lines`);
    assert.ok(!text.toLowerCase().includes(FRAMEWORK_NAME.toLowerCase()), `${file} spells out the package name; import it from meta.ts`);
  }
});
