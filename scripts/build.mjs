// Builds dist/ from src/: CommonJS JavaScript and .d.ts types from tsc, plus
// what ES module consumers need under "moduleResolution": "NodeNext":
//
//   - a .d.mts next to every .d.ts, with relative imports pointing at .mjs, so
//     TypeScript reads the types as an ES module. Inside them "discord.js"
//     then resolves to discord.js's own ESM types (index.d.mts), the same ones
//     the bot's code sees, so a Client passed to framework.attach() is the
//     same type on both sides.
//   - an .mjs wrapper per entry point (ENTRIES below) that re-exports the
//     CommonJS build by name, so ESM and CommonJS share one module instance.
//
//   node scripts/build.mjs               build into dist/
//   node scripts/build.mjs --out <dir>   build somewhere else (check-dist uses this)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const root = join(import.meta.dirname, "..");
const at = process.argv.indexOf("--out");
const out = at === -1 ? join(root, "dist") : process.argv[at + 1];
export const ENTRIES = ["index", "ui", "scheduler", "testing", "observability", "storage/mongo", "storage/postgres", "storage/redis", "storage/sqlite"];

rmSync(out, { recursive: true, force: true });
execFileSync(process.execPath, [join(root, "node_modules", "typescript", "bin", "tsc"), "-p", join(root, "tsconfig.json"), "--outDir", out], { stdio: "inherit" });

const list = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? list(join(dir, name)) : [join(dir, name)]));

// 1. .d.mts twins of every declaration file.
const SPECIFIER = /((?:from|import)\s*\(?\s*["'])(\.{1,2}(?:\/[^"']*)?)(["'])/g;
for (const file of list(out).filter((f) => f.endsWith(".d.ts"))) {
  const text = readFileSync(file, "utf8").replace(SPECIFIER, (whole, pre, spec, post) => {
    const base = join(dirname(file), spec);
    if (/^\.{1,2}$/.test(spec) && existsSync(join(base, "index.d.ts"))) return `${pre}${spec}/index.mjs${post}`;
    if (existsSync(`${base}.d.ts`)) return `${pre}${spec}.mjs${post}`;
    if (existsSync(join(base, "index.d.ts"))) return `${pre}${spec}/index.mjs${post}`;
    throw new Error(`${relative(out, file)}: can't resolve "${spec}"`);
  });
  writeFileSync(file.replace(/\.d\.ts$/, ".d.mts"), text);
}

// 2. ESM wrappers for the entry points, exporting every name the CommonJS build does.
for (const entry of ENTRIES) {
  const js = readFileSync(join(out, `${entry}.js`), "utf8");
  const names = new Set();
  for (const m of js.matchAll(/\bexports\.([A-Za-z_$][\w$]*)\s*=/g)) names.add(m[1]);
  for (const m of js.matchAll(/Object\.defineProperty\(exports,\s*"([A-Za-z_$][\w$]*)"/g)) names.add(m[1]);
  names.delete("__esModule");
  if (!names.size) throw new Error(`${entry}.js exports nothing`);
  const sorted = [...names].sort();
  const base = entry.slice(entry.lastIndexOf("/") + 1);
  const body = [
    `// ES module entry: re-exports the CommonJS build so both share one instance.`,
    `import cjs from "./${base}.js";`,
    ``,
    `export const {`,
    ...sorted.map((n) => `  ${n},`),
    `} = cjs;`,
    ``,
  ].join("\n");
  writeFileSync(join(out, `${entry}.mjs`), body);
}
console.log(`Built ${relative(root, out) || out}: CommonJS + types, ESM wrappers for ${ENTRIES.join(", ")}.`);
