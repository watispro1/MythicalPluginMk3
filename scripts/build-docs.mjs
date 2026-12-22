// Builds the generated parts of the docs site in docs/. The site stays static
// HTML, CSS and JS: this script only rewrites the text between
// <!-- docs:NAME:start --> and <!-- docs:NAME:end --> markers in docs/*.html,
// and writes docs/assets/search-index.js and docs/sitemap.xml.
//
//   head, header, footer   shared <head> tags, top bar and footer (every page)
//   api                    API reference from every entry point and its doc comments (api.html)
//   readme                 reference sections taken from README.md (docs.html)
//   guides                 docs/*.md (docs.html)
//   changelog              CHANGELOG.md (docs.html)
//   migration-changes      the 0.4.0 changelog entry (migration.html)
//   migration-changes-050  the 0.5.0 changelog entry (migration.html)
//   pkgjson                the package.json dependency lines (index.html, docs.html)
//
//   node scripts/build-docs.mjs          rewrite the files
//   node scripts/build-docs.mjs --check  fail when any of them is out of date
import { createRequire } from "node:module";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const root = join(import.meta.dirname, "..");
const REPO = "https://github.com/watispro1/MythicalPluginMk3";
const SITE = "https://watispro1.github.io/MythicalPluginMk3/";
const NPM = "https://www.npmjs.com/package/mythicalpluginmk3";
const read = (file) => readFileSync(join(root, file), "utf8").replace(/\r\n/g, "\n");
const pkg = JSON.parse(read("package.json"));
const VERSION = pkg.version;
const DJS = pkg.peerDependencies["discord.js"];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const slug = (s) =>
  String(s).toLowerCase().replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const strip = (html) => html.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

// Every page of the site. 404.html is served for unknown paths and is not in the sitemap.
const PAGES = {
  "index.html": { nav: "home", url: "", title: "MythicalPluginMk3 · Typed plugin framework for discord.js v14", short: "Home",
    description: "Build discord.js v14 bots out of typed plugins: per-guild config, permission levels, cooldowns, versioned buttons, a scheduler and diagnostics. On npm as mythicalpluginmk3." },
  "docs.html": { nav: "docs", url: "docs.html", title: "Docs · MythicalPluginMk3", short: "Docs",
    description: "Install MythicalPluginMk3, then learn its plugins, contexts, config, permissions, components, command registration, helpers, guides and changelog." },
  "api.html": { nav: "api", url: "api.html", title: "API reference · MythicalPluginMk3", short: "API reference",
    description: "Every export of mythicalpluginmk3 and its subpaths with its signature and doc comment, generated from the source. Filter by name or kind." },
  "generator.html": { nav: "generator", url: "generator.html", title: "Plugin starter generator · MythicalPluginMk3", short: "Plugin generator",
    description: "Pick a name, commands, cooldown, permission level and config fields, and get a ready MythicalPluginMk3 plugin file in TypeScript or JavaScript." },
  "faq.html": { nav: "faq", url: "faq.html", title: "FAQ & troubleshooting · MythicalPluginMk3", short: "FAQ",
    description: "Answers to common MythicalPluginMk3 questions: gateway intents, registering slash commands, CommonJS vs ESM, and the discord.js peer version." },
  "migration.html": { nav: "migration", url: "migration.html", title: "Migrating to 0.9 · MythicalPluginMk3", short: "Migration 0.8 → 0.9",
    description: "Upgrade a bot to MythicalPluginMk3 0.9: subpath moves (ui, scheduler, storage/mongo), AutocompleteContext, async useCooldown, Prometheus histograms, ctx.setConfig, defineButton/defineSelectMenu, defer and CLI diff/deploy." },
  "changelog.html": { nav: "changelog", url: "changelog.html", title: "Changelog · MythicalPluginMk3", short: "Changelog",
    description: "Every MythicalPluginMk3 release, newest first: what was added, changed and fixed in each version, from CHANGELOG.md." },
  "404.html": { nav: "", url: null, title: "Page not found · MythicalPluginMk3", short: "Not found",
    description: "This page doesn't exist. Search the MythicalPluginMk3 docs or head back home." },
};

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
  meta: "Meta", errors: "Errors", "config/schema": "Config schema", "config/jsonSchema": "Config schema", "config/resolve": "Config schema",
  "config/migrate": "Config schema", app: "Commands & handlers", "storage/types": "Storage", "storage/memory": "Storage",
  "storage/jsonFile": "Storage", "storage/configService": "Storage", permissions: "Permissions", cooldowns: "Cooldowns",
  customId: "Components & customIds", reply: "Replies", validate: "Plugins & registry", registry: "Plugins & registry",
  dependencies: "Plugins & registry", registration: "Command registration", "runtime/framework": "Framework",
  "runtime/guildData": "Framework", diagnostics: "Diagnostics", guildLifecycle: "Guild lifecycle",
  autocomplete: "Autocomplete", "runtime/options": "Framework", "runtime/pluginState": "Plugins & registry",
  types: "Defining plugins", componentBuilders: "Defining plugins", semver: "Plugins & registry", logger: "Framework", "runtime/health": "Diagnostics",
  "runtime/metrics": "Diagnostics", "runtime/host": "Framework", "runtime/scope": "Diagnostics",
  services: "Services & events", events: "Services & events",
  ui: "UI helpers (mythicalpluginmk3/ui)",
  scheduler: "Scheduler & rate limits (mythicalpluginmk3/scheduler)",
  rateLimit: "Scheduler & rate limits (mythicalpluginmk3/scheduler)",
  testing: "Testing (mythicalpluginmk3/testing)",
  "testing/harness": "Testing (mythicalpluginmk3/testing)",
  "testing/mocks": "Testing (mythicalpluginmk3/testing)",
  "testing/clock": "Testing (mythicalpluginmk3/testing)",
  "testing/payloads": "Testing (mythicalpluginmk3/testing)",
  observability: "Observability (mythicalpluginmk3/observability)",
  "storage/mongo": "Storage adapters (mythicalpluginmk3/storage/*)",
  "storage/sqlite": "Storage adapters (mythicalpluginmk3/storage/*)",
  "storage/redis": "Storage adapters (mythicalpluginmk3/storage/*)",
  "storage/postgres": "Storage adapters (mythicalpluginmk3/storage/*)",
};

// Entry points whose exports appear in the API reference, in this order.
const API_ENTRIES = [
  ["src/index.ts", "core", "mythicalpluginmk3"],
  ["src/ui.ts", "ui", "/ui"],
  ["src/scheduler.ts", "scheduler", "/scheduler"],
  ["src/testing.ts", "testing", "/testing"],
  ["src/observability.ts", "observability", "/observability"],
  ["src/storage/mongo.ts", "storage", "/storage/*"],
  ["src/storage/sqlite.ts", "storage", "/storage/*"],
  ["src/storage/redis.ts", "storage", "/storage/*"],
  ["src/storage/postgres.ts", "storage", "/storage/*"],
];

function apiEntries() {
  const program = ts.createProgram(API_ENTRIES.map(([file]) => join(root, file)), { strict: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, skipLibCheck: true, types: [] });
  const checker = program.getTypeChecker();
  const fmt = ts.TypeFormatFlags.NoTruncation;
  const printer = ts.createPrinter({ removeComments: true });
  const entries = [];
  const clip = (s, n = 600) => (s.length > n ? s.slice(0, n).replace(/\s+\S*$/, "") + " …" : s);

  const exported = [];
  for (const [file, entryKey, entryLabel] of API_ENTRIES) {
    const sf = program.getSourceFile(join(root, file));
    for (const sym of checker.getExportsOfModule(checker.getSymbolAtLocation(sf))) exported.push({ file, entryKey, entryLabel, sym });
  }
  const seen = new Set();
  for (const { entryKey, entryLabel, sym: exportSym } of exported) {
    const sym = exportSym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exportSym) : exportSym;
    const decl = sym?.declarations?.[0];
    if (!sym || !decl) continue;
    const mod = relative(join(root, "src"), decl.getSourceFile().fileName).replace(/\\/g, "/").replace(/\.ts$/, "");
    const name = exportSym.name;
    if (seen.has(`${entryKey}:${name}`)) continue;
    seen.add(`${entryKey}:${name}`);
    let kind = "const";
    let sig = "";
    const src = decl.getSourceFile();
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
    const doc = ts.displayPartsToString(sym.getDocumentationComment(checker)).replace(/\r\n/g, "\n").trim();
    const group = GROUPS[mod] ?? "Other";
    entries.push({ name, kind, sig, doc, group, entryKey, entryLabel, file: relative(root, src.fileName).replace(/\\/g, "/") });
  }
  return entries;
}

// ---------------------------------------------------------------- API page
const KIND_ORDER = { class: 0, function: 1, const: 2, interface: 3, type: 4 };
const ENTRIES = apiEntries();

function api() {
  const groups = new Map();
  for (const e of ENTRIES) groups.set(e.group, [...(groups.get(e.group) ?? []), e]);
  const kinds = [...new Set(ENTRIES.map((e) => e.kind))].sort((a, b) => KIND_ORDER[a] - KIND_ORDER[b]);
  const entryTabs = [
    ["all", "All entry points"],
    ["core", "mythicalpluginmk3"],
    ["ui", "/ui"],
    ["scheduler", "/scheduler"],
    ["testing", "/testing"],
    ["observability", "/observability"],
    ["storage", "/storage/*"],
  ];
  let html = `<div class="api-tools">
<div class="api-filter" role="search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
<label class="sr-only" for="api-q">Filter the API by keyword</label><input id="api-q" type="search" placeholder="Filter by keyword: cooldown, defineButton, setConfig…" autocomplete="off" spellcheck="false" aria-describedby="api-count" /></div>
<div class="api-filters-row">
<div class="chips" role="group" aria-label="Filter by entry point">${entryTabs.map(([k, label], idx) => `<button type="button" class="chip" data-entry-filter="${k}" aria-pressed="${idx === 0 ? "true" : "false"}">${esc(label)}</button>`).join("")}</div>
<div class="chips" role="group" aria-label="Filter by kind"><button type="button" class="chip" data-kind-filter="all" aria-pressed="true">All</button>${kinds.map((k) => `<button type="button" class="chip" data-kind-filter="${k}" aria-pressed="false">${k}</button>`).join("")}</div>
</div>
<p class="api-count" id="api-count" aria-live="polite">${ENTRIES.length} exports</p>
</div>
<p class="muted">Generated from the TypeScript source across all package entry points: ${ENTRIES.length} exports in ${groups.size} groups. Every symbol has a deep link and source link.</p>
<nav class="chips" aria-label="API groups">${[...groups.keys()].map((g) => `<a class="chip" href="#api-g-${slug(g)}">${esc(g)}</a>`).join("")}</nav>
`;
  for (const [group, list] of groups) {
    list.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name));
    html += `<section class="api-group doc-section" aria-labelledby="api-g-${slug(group)}"><h3 id="api-g-${slug(group)}">${esc(group)}</h3>\n<div class="api-list">\n`;
    for (const e of list) {
      const id = `api-${e.name}`;
      const doc = e.doc ? markdown(e.doc, { link: repoLink(e.file) }).html : "";
      html += `<article class="api-item" id="${id}" data-name="${esc(e.name)}" data-kind="${e.kind}" data-entry="${e.entryKey}" data-search="${esc(`${e.name} ${e.kind} ${e.entryLabel} ${group}`)}">` +
        `<header><h4><a href="#${id}"><code>${esc(e.name)}</code></a></h4><span class="kind kind-${e.kind}">${e.kind}</span>` +
        `<span class="entry-tag">${esc(e.entryLabel)}</span>` +
        `<a class="src" href="${REPO}/blob/main/${e.file}" aria-label="Source of ${esc(e.name)}: ${esc(e.file)}">${esc(e.file)}</a></header>` +
        (e.sig ? `<pre class="sig"><code class="language-ts">${esc(e.sig)}</code></pre>` : "") +
        (doc ? `<div class="doc">${doc}</div>` : "") +
        `</article>\n`;
    }
    html += `</div></section>\n`;
  }
  return html;
}

// ---------------------------------------------------------------- README sections, guides, changelog
// Reference sections lifted from README.md, so the site and the README never disagree.
const README_SECTIONS = [
  ["Contexts", "contexts", 3],
  ["Commands without a plugin", "app", 2],
  ["Config", "config", 2],
  ["Permissions", "permissions", 2],
  ["Components and customIds", "components", 2],
  ["Command registration", "registration", 2],
  ["Using it inside an existing bot", "existing-bot", 2],
  ["Errors", "errors", 2],
  ["Hot reload and scoped resources", "hot-reload", 2],
  ["Dependency versions", "versions", 2],
  ["Health and errors in plugins", "health", 2],
  ["Testing your plugins", "testing", 2],
];
function readmeSection(title, depth) {
  const src = read("README.md").replace(/\r\n/g, "\n");
  const start = src.indexOf(`\n${"#".repeat(depth)} ${title}\n`);
  if (start < 0) throw new Error(`README.md has no "${title}" section`);
  const body = src.slice(start + title.length + depth + 3);
  const end = body.search(/\n#{1,2} /);
  return end < 0 ? body : body.slice(0, end);
}
function readme() {
  return README_SECTIONS.map(([title, id, depth]) => {
    const { html } = markdown(readmeSection(title, depth), { link: repoLink("README.md"), idPrefix: `${id}-` });
    return `<section class="doc-section" id="${id}">\n<h2>${esc(title)}</h2>\n${html}\n</section>`;
  }).join("\n") + "\n";
}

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

function releases() {
  const src = read("CHANGELOG.md").replace(/^\[[^\]]+\]: .*$/gm, "");
  return src.split(/^## /m).slice(1).map((part) => {
    const [head, ...rest] = part.split("\n");
    const m = /^\[?(\d+\.\d+\.\d+)\]?\s*(?:-\s*|\()?(\d{4}-\d{2}-\d{2})?\)?/.exec(head);
    return { version: m?.[1] ?? head, date: m?.[2] ?? "", body: rest.join("\n") };
  });
}
const RELEASES = releases();
const LAST_DATE = RELEASES.find((r) => r.date)?.date ?? "";

function changelog() {
  return RELEASES.map(({ version, date, body }, n) => {
    const { html } = markdown(body, { link: repoLink("CHANGELOG.md"), idPrefix: `v${version.replace(/\./g, "")}-`, shift: 1 });
    return `<details class="release" id="v${version.replace(/\./g, "-")}"${n === 0 ? " open" : ""}><summary><span class="rel-v">${esc(version)}</span>` +
      (date ? `<time datetime="${date}">${date}</time>` : "") + (n === 0 ? `<span class="tag-new">latest</span>` : "") +
      `<a class="src" href="${REPO}/releases/tag/v${esc(version)}">release</a></summary>\n<div class="release-body">${html}</div></details>`;
  }).join("\n") + "\n";
}

function releaseBody(version) {
  const r = RELEASES.find((x) => x.version === version);
  if (!r) throw new Error(`CHANGELOG.md has no ${version} entry`);
  return `<div class="release-body">${markdown(r.body, { link: repoLink("CHANGELOG.md"), idPrefix: `c${version.replace(/\./g, "")}-`, shift: 1 }).html}</div>\n`;
}
const migrationChanges = () => releaseBody("0.4.0");
const migrationChanges050 = () => releaseBody("0.5.0");
const migrationChanges060 = () => releaseBody("0.6.0");
const migrationChanges070 = () => releaseBody("0.7.0");
const migrationChanges080 = () => releaseBody("0.8.0");
const migrationChanges090 = () => releaseBody("0.9.0");
const versionLabel = () => `v${VERSION}`;

function docsSidebar() {
  const guideFiles = readdirSync(join(root, "docs")).filter((f) => f.endsWith(".md")).sort();
  const guideLinks = guideFiles.map((f) => {
    const src = read(`docs/${f}`);
    const title = /^# (.*)$/m.exec(src)?.[1] ?? f;
    const base = f.replace(/\.md$/, "");
    return `<li><a href="#guide-${base}">${esc(title)}</a></li>`;
  });
  const refLinks = README_SECTIONS.map(([title, id]) => `<li><a href="#${id}">${esc(title)}</a></li>`);
  return `<nav class="docs-sidebar-nav" aria-label="Documentation sections">
  <div class="sidebar-group">
    <p class="sidebar-title">Core Reference</p>
    <ul>${refLinks.join("")}</ul>
  </div>
  <div class="sidebar-group">
    <p class="sidebar-title">Guides</p>
    <ul>${guideLinks.join("")}</ul>
  </div>
  <div class="sidebar-group">
    <p class="sidebar-title">More</p>
    <ul>
      <li><a href="api.html">API Reference</a></li>
      <li><a href="generator.html">Starter Generator</a></li>
      <li><a href="migration.html">Migration 0.8 → 0.9</a></li>
      <li><a href="changelog.html">Changelog</a></li>
    </ul>
  </div>
</nav>`;
}

const pkgjson = () =>
  `<pre data-lang="json"><code class="language-json">"dependencies": {\n  "discord.js": "^14.28.1",\n  "mythicalpluginmk3": "^${VERSION}"\n}</code></pre>`;

// ---------------------------------------------------------------- shared chrome
const ICON = {
  gh: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.4-5.27 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
  menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>`,
  moon: `<svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>`,
  sun: `<svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
  close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>`,
};

const NAV = [
  ["docs", "docs.html", "Docs"],
  ["api", "api.html", "API"],
  ["generator", "generator.html", "Generator"],
  ["faq", "faq.html", "FAQ"],
  ["migration", "migration.html", "Migrate"],
  ["changelog", "changelog.html", "Changelog"],
  ["showcase", "./#showcase", "Showcase"],
];

function header() {
  return `
<a class="skip" href="#content">Skip to content</a>
<header class="topbar">
  <div class="wrap topbar-in">
    <a class="brand" href="./" aria-label="MythicalPluginMk3 home">
      <img src="favicon.svg" alt="" width="28" height="28" />
      <span class="brand-name">MythicalPluginMk3</span>
      <span class="badge">v${VERSION}</span>
    </a>
    <nav class="mainnav" id="mainnav" aria-label="Main">
      ${NAV.map(([key, href, label]) => `<a href="${href}" data-nav="${key}">${label}</a>`).join("\n      ")}
      <a class="nav-extra" href="${REPO}">GitHub</a>
      <a class="nav-extra" href="${NPM}">npm</a>
    </nav>
    <span class="spacer"></span>
    <button class="btn search-btn" type="button" data-open-search aria-label="Search the docs (press / or Ctrl+K)">${ICON.search}<span class="search-label">Search</span><kbd>/</kbd></button>
    <a class="icon-btn gh-btn" href="${REPO}" aria-label="MythicalPluginMk3 on GitHub">${ICON.gh}</a>
    <button class="icon-btn theme-btn" id="theme-btn" type="button" aria-label="Switch to dark theme" aria-pressed="false">${ICON.moon}${ICON.sun}</button>
    <button class="icon-btn menu-btn" id="menu-btn" type="button" aria-label="Open menu" aria-controls="mainnav" aria-expanded="false">${ICON.menu}</button>
  </div>
</header>
<dialog class="palette" id="palette" closedby="any" aria-label="Search the docs">
  <div class="palette-head">
    ${ICON.search}
    <label class="sr-only" for="palette-q">Search pages, guides and the API</label>
    <input id="palette-q" type="search" placeholder="Search pages, guides and the API" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="palette-results" aria-autocomplete="list" />
    <button class="icon-btn" id="palette-close" type="button" aria-label="Close search">${ICON.close}</button>
  </div>
  <ul class="palette-results" id="palette-results" role="listbox" aria-label="Search results"></ul>
  <p class="sr-only" id="palette-status" aria-live="polite"></p>
  <div class="palette-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> to move</span><span><kbd>Enter</kbd> to open</span><span><kbd>Esc</kbd> to close</span><span><kbd>/</kbd> or <kbd>Ctrl</kbd> <kbd>K</kbd> to search</span></div>
</dialog>
`;
}

function footer() {
  const col = (title, links) => `<div><h2>${title}</h2><ul>${links.map(([h, l]) => `<li><a href="${h}">${l}</a></li>`).join("")}</ul></div>`;
  return `
<footer class="site">
  <div class="wrap">
    <div class="foot-grid">
      <div class="foot-brand">
        <a class="brand" href="./"><img src="favicon.svg" alt="" width="28" height="28" /><span class="brand-name">MythicalPluginMk3</span></a>
        <p>A typed plugin framework for discord.js v14 bots. MIT licensed, no runtime dependencies.</p>
      </div>
      ${col("Learn", [["./#quickstart", "Quick start"], ["docs.html", "Docs"], ["api.html", "API reference"], ["faq.html", "FAQ"], ["migration.html", "Migrate"]])}
      ${col("Build", [["generator.html", "Plugin generator"], [`${REPO}/tree/main/examples`, "Example bots"], ["./#showcase", "Showcase"], ["changelog.html", "Changelog"]])}
      ${col("Project", [[REPO, "GitHub"], [NPM, "npm"], [`${REPO}/releases`, "Releases"], [`${REPO}/issues`, "Issues"], [`${REPO}/blob/main/CONTRIBUTING.md`, "Contributing"]])}
    </div>
    <p class="foot-legal">MythicalPluginMk3 v${VERSION} · MIT licensed · Not affiliated with Discord or discord.js. This site sets no cookies and loads nothing from third parties except the live version and download counts from npm.</p>
  </div>
</footer>
`;
}

function jsonLd(file, html) {
  const p = PAGES[file];
  const url = SITE + (p.url ?? "");
  const crumbs = (name) => ({ "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: "MythicalPluginMk3", item: SITE },
    { "@type": "ListItem", position: 2, name, item: url },
  ] });
  let data;
  if (file === "index.html") {
    data = [
      { "@context": "https://schema.org", "@type": "WebSite", name: "MythicalPluginMk3", url: SITE, description: p.description,
        potentialAction: { "@type": "SearchAction", target: `${SITE}api.html?q={search_term_string}`, "query-input": "required name=search_term_string" } },
      { "@context": "https://schema.org", "@type": "SoftwareSourceCode", name: "MythicalPluginMk3", description: pkg.description,
        codeRepository: REPO, programmingLanguage: "TypeScript", runtimePlatform: "Node.js 22+", license: "https://opensource.org/licenses/MIT",
        version: VERSION, url: SITE, sameAs: [NPM, REPO], author: { "@type": "Person", name: "Alteric Turner", url: "https://github.com/watispro1" } },
    ];
  } else if (file === "faq.html") {
    const qa = [...html.matchAll(/<details[^>]*id="([^"]+)"[^>]*>\s*<summary>([\s\S]*?)<\/summary>\s*<div class="answer">([\s\S]*?)<\/div>\s*<\/details>/g)];
    data = [
      { "@context": "https://schema.org", "@type": "FAQPage", url, mainEntity: qa.map((m) => ({
        "@type": "Question", name: strip(m[2]), acceptedAnswer: { "@type": "Answer", text: strip(m[3].replace(/<pre[\s\S]*?<\/pre>/g, " ")).slice(0, 600) } })) },
      { "@context": "https://schema.org", ...crumbs(p.short) },
    ];
  } else if (file === "404.html") {
    return "";
  } else {
    data = [
      { "@context": "https://schema.org", "@type": "TechArticle", headline: p.title.replace(/ · .*$/, ""), description: p.description, url,
        dateModified: LAST_DATE, proficiencyLevel: "Beginner", about: { "@type": "SoftwareSourceCode", name: "MythicalPluginMk3", codeRepository: REPO } },
      { "@context": "https://schema.org", ...crumbs(p.short) },
    ];
  }
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

function head(file, html) {
  const p = PAGES[file];
  const url = SITE + (p.url ?? "");
  const lines = [
    `<meta charset="UTF-8" />`,
    `<meta name="viewport" content="width=device-width, initial-scale=1" />`,
    `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src https://registry.npmjs.org https://api.npmjs.org; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'" />`,
    `<meta name="referrer" content="strict-origin-when-cross-origin" />`,
    file === "404.html" ? `<base href="/MythicalPluginMk3/" />` : "",
    `<title>${esc(p.title)}</title>`,
    `<meta name="description" content="${esc(p.description)}" />`,
    file === "404.html" ? `<meta name="robots" content="noindex" />` : `<link rel="canonical" href="${url}" />`,
    `<meta name="theme-color" content="#fbfaf7" />`,
    `<meta name="color-scheme" content="light dark" />`,
    `<meta name="author" content="Alteric Turner" />`,
    `<link rel="icon" href="favicon.svg" type="image/svg+xml" />`,
    `<link rel="stylesheet" href="assets/site.css" />`,
    `<script src="assets/theme.js"></script>`,
    `<script src="assets/site.js" defer></script>`,
    `<meta property="og:type" content="${file === "index.html" ? "website" : "article"}" />`,
    `<meta property="og:site_name" content="MythicalPluginMk3" />`,
    `<meta property="og:title" content="${esc(p.title)}" />`,
    `<meta property="og:description" content="${esc(p.description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta property="og:image" content="${SITE}og.png" />`,
    `<meta property="og:image:type" content="image/png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="MythicalPluginMk3: a typed plugin framework for discord.js v14" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(p.title)}" />`,
    `<meta name="twitter:description" content="${esc(p.description)}" />`,
    `<meta name="twitter:image" content="${SITE}og.png" />`,
    `<meta name="twitter:image:alt" content="MythicalPluginMk3: a typed plugin framework for discord.js v14" />`,
    jsonLd(file, html),
  ].filter(Boolean);
  return `\n  ${lines.join("\n  ")}\n  `;
}

// ---------------------------------------------------------------- search index & sitemap
function searchIndex(pages) {
  const out = [];
  for (const [file, html] of pages) {
    const p = PAGES[file];
    if (file === "404.html") continue;
    const base = file === "index.html" ? "./" : file;
    out.push([p.short === "Home" ? "Home: MythicalPluginMk3" : p.short, "Page", base, p.description]);
    const where = p.short;
    for (const m of html.matchAll(/<(h2|h3) id="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g)) {
      if (m[2].startsWith("api-g-")) { out.push([strip(m[3]), "API group", `${base}#${m[2]}`]); continue; }
      out.push([strip(m[3]), where, `${base}#${m[2]}`]);
    }
    for (const m of html.matchAll(/<details[^>]*id="([^"]+)"[^>]*>\s*<summary>([\s\S]*?)<\/summary>/g)) {
      out.push([strip(m[2]).replace(/release$/, "").trim(), where, `${base}#${m[1]}`]);
    }
  }
  for (const e of ENTRIES) {
    const first = e.doc.replace(/\r?\n/g, " ").split(/(?<=\.)\s/)[0] ?? "";
    out.push([e.name, `${e.kind} · ${e.group}`, `api.html#api-${e.name}`, first.slice(0, 160)]);
  }
  const seen = new Set();
  const list = out.filter((e) => { const k = e[2]; if (seen.has(k)) return false; seen.add(k); return true; });
  return `// Generated by scripts/build-docs.mjs. [title, where, url, text]\nwindow.MPM3_SEARCH = ${JSON.stringify(list)};\n`;
}

function sitemap() {
  const urls = Object.values(PAGES).filter((p) => p.url !== null).map((p) =>
    `  <url><loc>${SITE}${p.url}</loc><lastmod>${LAST_DATE}</lastmod><priority>${p.url === "" ? "1.0" : "0.8"}</priority></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

// ---------------------------------------------------------------- write
const MAKERS = { header, footer, api, readme, guides, changelog, "docs-sidebar": docsSidebar, "migration-changes": migrationChanges, "migration-changes-050": migrationChanges050, "migration-changes-060": migrationChanges060, "migration-changes-070": migrationChanges070, "migration-changes-080": migrationChanges080, "migration-changes-090": migrationChanges090, version: versionLabel, pkgjson };
const outputs = new Map();
const pageHtml = [];
for (const file of Object.keys(PAGES)) {
  const path = join(root, "docs", file);
  if (!existsSync(path)) throw new Error(`docs/${file} is missing`);
  const before = readFileSync(path, "utf8");
  let after = before;
  const fill = (name, make) => {
    const re = new RegExp(`(<!-- docs:${name}:start -->)[\\s\\S]*?(<!-- docs:${name}:end -->)`, "g");
    after = after.replace(re, (_, a, b) => a + make() + b);
  };
  for (const name of ["header", "footer", "head"]) {
    if (!after.includes(`<!-- docs:${name}:start -->`)) throw new Error(`docs/${file} has no docs:${name} markers`);
  }
  for (const [name, make] of Object.entries(MAKERS)) fill(name, make);
  fill("head", () => head(file, after));
  outputs.set(path, [before, after]);
  pageHtml.push([file, after]);
}
const indexPath = join(root, "docs/assets/search-index.js");
const sitemapPath = join(root, "docs/sitemap.xml");
for (const [path, content] of [[indexPath, searchIndex(pageHtml)], [sitemapPath, sitemap()]]) {
  outputs.set(path, [existsSync(path) ? readFileSync(path, "utf8") : "", content]);
}

const stale = [...outputs].filter(([, [before, after]]) => before !== after).map(([p]) => relative(root, p));
if (process.argv.includes("--check")) {
  if (stale.length) {
    console.error(`Out of date: ${stale.join(", ")}. Run npm run docs and commit the result.`);
    process.exit(1);
  }
  console.log(`The docs site is up to date (${outputs.size} files).`);
} else {
  for (const [path, [before, after]] of outputs) if (before !== after) writeFileSync(path, after);
  console.log(stale.length ? `Updated: ${stale.join(", ")}.` : "The docs site was already up to date.");
}
