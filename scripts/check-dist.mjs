// Fails when the committed dist/ is not what `npm run build` produces from
// src/. Installs from git use the committed dist, so it has to stay current.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

const out = mkdtempSync(join(tmpdir(), "dist-check-"));
const tsc = join("node_modules", "typescript", "bin", "tsc");
execFileSync(process.execPath, [tsc, "-p", "tsconfig.json", "--outDir", out], { stdio: "inherit" });

const list = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? list(full) : [full];
  });

const fresh = list(out).map((f) => relative(out, f)).sort();
const committed = list("dist").map((f) => relative("dist", f)).sort();
const problems = [];
for (const f of new Set([...fresh, ...committed])) {
  if (!fresh.includes(f)) problems.push(`dist/${f} is not built from src any more`);
  else if (!committed.includes(f)) problems.push(`dist/${f} is missing`);
  else if (readFileSync(join(out, f), "utf8") !== readFileSync(join("dist", f), "utf8")) problems.push(`dist/${f} is out of date`);
}
rmSync(out, { recursive: true, force: true });
if (problems.length) {
  console.error(`${problems.join("\n")}\nRun npm run build and commit dist/.`);
  process.exit(1);
}
console.log(`dist/ matches src/ (${fresh.length} files).`);
