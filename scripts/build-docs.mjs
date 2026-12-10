// Fills the generated parts of docs/index.html: the API reference (from the
// exports of src/index.ts and their doc comments), the guides (docs/*.md) and
// the changelog (CHANGELOG.md). The site itself stays static: this only
// rewrites the text between the <!-- docs:NAME:start/end --> markers.
//
//   node scripts/build-docs.mjs          rewrite docs/index.html
//   node scripts/build-docs.mjs --check  fail when it is out of date
import { createRequire } from "node:module";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const root = join(import.meta.dirname, "..");
const REPO = "https://github.com/watispro1/MythicalPluginMk3";
const read = (file) => readFileSync(join(root, file), "utf8");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const slug = (s) =>
  String(s).toLowerCase().replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// ---------------------------------------------------------------- markdown
// A small renderer for the markdown this repo writes: headings, paragraphs,
// lists, fenced code, tables, inline code, bold, italics and links.
function inline(text, link) {
  const codes = [];
  let s = text.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => `<a href="${esc(link(href.replace(/&amp;/g, "&")))}">${label}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:]|$)/g, "$1<em>$2</em>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[Number(i)])}</code>`);
}

function markdown(src, { link = (h) => h, idPrefix = "", shift = 0, skipH1 = false } = {}) {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  const headings = [];
  let i = 0;
  const isBlockStart = (l) => /^(#{1,6} |```|\s*[-*] |\s*\d+\. |\|)/.test(l);
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = /^```(\w*)/.exec(line);
    if (fence) {
      const body = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) body.push(lines[i]);
      i++;
      const lang = fence[1] || "text";
      out.push(`<pre data-lang="${esc(lang)}"><code class="language-${esc(lang)}">${esc(body.join("\n"))}</code></pre>`);
      continue;
    }
    const h = /^(#{1,6}) (.*)$/.exec(line);
    if (h) {
      i++;
      if (skipH1 && h[1].length === 1) continue;
      const level = Math.min(6, h[1].length + shift);
      const id = idPrefix + slug(h[2]);
      headings.push({ level, id, text: h[2].replace(/`/g, "") });
      out.push(`<h${level} id="${id}">${inline(h[2], link)}</h${level}>`);
      continue;
    }
    if (line.startsWith("|")) {
      const rows = [];
      for (; i < lines.length && lines[i].startsWith("|"); i++) rows.push(lines[i]);
      const cells = (r) => r.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const [head, , ...body] = rows;
      out.push(
        `<div class="table-wrap"><table><thead><tr>${cells(head).map((c) => `<th scope="col">${inline(c, link)}</th>`).join("")}</tr></thead><tbody>` +
          body.map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c, link)}</td>`).join("")}</tr>`).join("") +
          `</tbody></table></div>`,
      );
      continue;
    }
    const li = /^(\s*)([-*]|\d+\.) (.*)$/.exec(line);
    if (li) {
      const ordered = /\d/.test(li[2]);
      const items = [];
      while (i < lines.length) {
        const m = /^(\s*)([-*]|\d+\.) (.*)$/.exec(lines[i]);
        if (m) { items.push(m[3]); i++; continue; }
        if (lines[i].trim() && /^\s+/.test(lines[i]) && items.length) { items[items.length - 1] += " " + lines[i].trim(); i++; continue; }
        break;
      }
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag}>${items.map((t) => `<li>${inline(t, link)}</li>`).join("")}</${tag}>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) para.push(lines[i++].trim());
    out.push(`<p>${inline(para.join(" "), link)}</p>`);
  }
  return { html: out.join("\n"), headings };
}

// Links in the markdown are relative to the file; on the site they point at GitHub.
const repoLink = (from) => (href) => {
  if (/^(https?:|mailto:|#)/.test(href)) return href;
  const target = relative(root, join(root, from, "..", href)).replace(/\\/g, "/");
  return `${REPO}/blob/main/${target}`;
};

// ---------------------------------------------------------------- API
const GROUPS = {
  meta: "Meta", errors: "Errors", "config/schema": "Config schema", "config/resolve": "Config schema",
  "config/migrate": "Config schema", "storage/types": "Storage", "storage/memory": "Storage", "storage/mongo": "Storage",
  "storage/configService": "Storage", permissions: "Permissions", cooldowns: "Cooldowns", customId: "Components & customIds",
  reply: "Replies", validate: "Plugins & registry", registry: "Plugins & registry", dependencies: "Plugins & registry",
  registration: "Command registration", "runtime/framework": "Framework", "runtime/guildData": "Framework",
  diagnostics: "Diagnostics", scheduler: "Scheduler", guildLifecycle: "Guild lifecycle", ergonomics: "Modals & selects",
  rateLimit: "Rate limits", autocomplete: "Autocomplete", sharding: "Sharding", "runtime/options": "Framework",
  "runtime/pluginState": "Plugins & registry", types: "Defining plugins",
};

function api() {
  const program = ts.createProgram([join(root, "src/index.ts")], { strict: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, skipLibCheck: true, types: [] });
  const checker = program.getTypeChecker();
  const index = program.getSourceFile(join(root, "src/index.ts"));
  const fmt = ts.TypeFormatFlags.NoTruncation;
  const printer = ts.createPrinter({ removeComments: true });
  const entries = [];
  const clip = (s, n = 600) => (s.length > n ? s.slice(0, n).replace(/\s+\S*$/, "") + " …" : s);

  for (const stmt of index.statements) {
    if (!ts.isExportDeclaration(stmt) || !stmt.exportClause || !ts.isNamedExports(stmt.exportClause)) continue;
    const mod = stmt.moduleSpecifier.text.replace(/^\.\//, "");
    for (const el of stmt.exportClause.elements) {
      const local = checker.getSymbolAtLocation(el.name);
      const sym = local && local.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(local) : local;
      const decl = sym?.declarations?.[0];
      if (!sym || !decl) continue;
      const name = el.name.text;
      let kind = "const";
      let sig = "";
      const src = decl.getSourceFile();
      // Printed declarations keep their line breaks; long ones are cut after a few lines.
      const text = (node) => {
        const lines = printer.printNode(ts.EmitHint.Unspecified, node, src).replace(/    /g, "  ").trim().split("\n");
        return lines.length > 16 ? [...lines.slice(0, 14), "  // … see the source", lines[lines.length - 1]].join("\n") : lines.join("\n");
      };
      if (ts.isFunctionDeclaration(decl)) {
        kind = "function";
        const type = checker.getTypeOfSymbolAtLocation(sym, decl);
        sig = type.getCallSignatures().map((s) => `${name}${checker.signatureToString(s, undefined, fmt)}`).join("\n");
      } else if (ts.isClassDeclaration(decl)) {
        kind = "class";
        const members = decl.members
          .filter((m) => m.name && !(ts.getCombinedModifierFlags(m) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) && !(m.name && ts.isPrivateIdentifier(m.name)))
          .map((m) => (ts.isMethodDeclaration(m) ? `${m.name.getText(src)}()` : m.name.getText(src)));
        const ctor = decl.members.find(ts.isConstructorDeclaration);
        sig = `class ${name}${ctor ? `(${ctor.parameters.map((p) => p.getText(src).replace(/\s+/g, " ").replace(/^(private|public|protected|readonly)\s+(readonly\s+)?/, "")).join(", ")})` : ""}`;
        if (members.length) sig += `\n  ${[...new Set(members)].join(", ")}`;
      } else if (ts.isInterfaceDeclaration(decl)) {
        kind = "interface";
        sig = text(decl).replace(/^export /, "");
      } else if (ts.isTypeAliasDeclaration(decl)) {
        kind = "type";
        sig = text(decl).replace(/^export /, "");
      } else if (ts.isVariableDeclaration(decl)) {
        kind = "const";
        const type = checker.getTypeOfSymbolAtLocation(sym, decl);
        const fns = type.getCallSignatures();
        if (fns.length && !decl.initializer?.getText(src).startsWith("{")) {
          kind = "function";
          sig = fns.map((s) => `${name}${checker.signatureToString(s, undefined, fmt)}`).join("\n");
        } else {
          sig = clip(`const ${name}: ${checker.typeToString(type, undefined, fmt)}`, 400);
        }
      }
      const doc = ts.displayPartsToString(sym.getDocumentationComment(checker)).trim();
      entries.push({ name, kind, sig, doc, group: GROUPS[mod] ?? "Other", file: relative(root, src.fileName).replace(/\\/g, "/") });
    }
  }

  const groups = new Map();
  for (const e of entries) groups.set(e.group, [...(groups.get(e.group) ?? []), e]);
  const kindOrder = { class: 0, function: 1, const: 2, interface: 3, type: 4 };
  let html = `<p class="muted">Generated from <a href="${REPO}/blob/main/src/index.ts"><code>src/index.ts</code></a>: ${entries.length} exports in ${groups.size} groups. Filter with the search box, or jump to a group.</p>\n`;
  html += `<div class="chips" role="list">${[...groups.keys()].map((g) => `<a role="listitem" class="chip" href="#api-g-${slug(g)}">${esc(g)}</a>`).join("")}</div>\n`;
  for (const [group, list] of groups) {
    list.sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind] || a.name.localeCompare(b.name));
    html += `<h3 id="api-g-${slug(group)}">${esc(group)}</h3>\n<div class="api-list">\n`;
    for (const e of list) {
      const id = `api-${e.name}`;
      const doc = e.doc ? markdown(e.doc, { link: repoLink(e.file) }).html : "";
      html += `<article class="api-item" id="${id}" data-search="${esc(`${e.name} ${e.kind} ${group}`)}">` +
        `<header><h4><a href="#${id}"><code>${esc(e.name)}</code></a></h4><span class="kind kind-${e.kind}">${e.kind}</span>` +
        `<a class="src" href="${REPO}/blob/main/${e.file}" aria-label="Source of ${esc(e.name)}">${esc(e.file)}</a></header>` +
        (e.sig ? `<pre class="sig"><code class="language-ts">${esc(e.sig)}</code></pre>` : "") +
        (doc ? `<div class="doc">${doc}</div>` : "") +
        `</article>\n`;
    }
    html += `</div>\n`;
  }
  return html;
}

// ---------------------------------------------------------------- guides & changelog
function guides() {
  const files = readdirSync(join(root, "docs")).filter((f) => f.endsWith(".md")).sort();
  let html = `<p class="muted">The guides in <a href="${REPO}/tree/main/docs"><code>docs/</code></a>, rendered here. Each one also opens on GitHub.</p>\n`;
  const titles = [];
  const bodies = [];
  for (const f of files) {
    const src = read(`docs/${f}`);
    const title = /^# (.*)$/m.exec(src)?.[1] ?? f;
    const base = f.replace(/\.md$/, "");
    const { html: body } = markdown(src.replace(/^Back to the \[README\]\([^)]*\)\.\s*/m, ""), { link: repoLink(`docs/${f}`), idPrefix: `${base}-`, shift: 1, skipH1: true });
    titles.push(`<a class="chip" href="#guide-${base}">${inline(title, (h) => h)}</a>`);
    bodies.push(
      `<article class="guide" id="guide-${base}"><header class="guide-head"><h3>${inline(title, (h) => h)}</h3>` +
        `<a class="src" href="${REPO}/blob/main/docs/${f}">docs/${f}</a></header>\n${body}\n</article>`,
    );
  }
  return `${html}<div class="chips">${titles.join("")}</div>\n${bodies.join("\n")}\n`;
}

function changelog() {
  const src = read("CHANGELOG.md").replace(/^\[[^\]]+\]: .*$/gm, "");
  const parts = src.split(/^## /m).slice(1);
  return parts
    .map((part, n) => {
      const [head, ...rest] = part.split("\n");
      const m = /^\[?(\d+\.\d+\.\d+)\]?\s*(?:-\s*|\()?(\d{4}-\d{2}-\d{2})?\)?/.exec(head);
      const version = m?.[1] ?? head;
      const date = m?.[2] ?? "";
      const { html } = markdown(rest.join("\n"), { link: repoLink("CHANGELOG.md"), idPrefix: `v${version.replace(/\./g, "")}-`, shift: 1 });
      return `<details class="release" id="v${version.replace(/\./g, "-")}"${n === 0 ? " open" : ""}><summary><span class="rel-v">${esc(version)}</span>` +
        (date ? `<time datetime="${date}">${date}</time>` : "") + (n === 0 ? `<span class="tag-new">latest</span>` : "") +
        `<a class="src" href="${REPO}/releases/tag/v${esc(version)}">release</a></summary>\n<div class="release-body">${html}</div></details>`;
    })
    .join("\n") + "\n";
}

// ---------------------------------------------------------------- write
const file = join(root, "docs/index.html");
const before = readFileSync(file, "utf8");
let after = before;
for (const [name, make] of [["api", api], ["guides", guides], ["changelog", changelog]]) {
  const re = new RegExp(`(<!-- docs:${name}:start -->\\n)[\\s\\S]*?(<!-- docs:${name}:end -->)`);
  if (!re.test(after)) throw new Error(`docs/index.html has no docs:${name} markers`);
  const content = make();
  after = after.replace(re, (_, a, b) => a + content + b);
}
if (process.argv.includes("--check")) {
  if (after !== before) {
    console.error("docs/index.html is out of date. Run npm run docs and commit it.");
    process.exit(1);
  }
  console.log("docs/index.html is up to date.");
} else {
  writeFileSync(file, after);
  console.log("docs/index.html updated.");
}
