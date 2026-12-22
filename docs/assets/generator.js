/*
 * Plugin starter generator for the MythicalPluginMk3 docs site.
 *
 * generate(options) turns a few choices into a plugin file written against
 * the real API (definePlugin, defineCommand, defineComponent, field). It runs
 * in the browser (window.MPM3Generator) and in Node (module.exports), so the
 * test suite type-checks and loads what the page produces.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.MPM3Generator = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // The same rules the framework checks at startup (src/validate.ts).
  var PLUGIN_NAME = /^[a-z][a-z0-9-]{0,31}$/;
  var COMMAND_NAME = /^[a-z0-9_-]{1,32}$/;
  var CONFIG_KEY = /^[a-zA-Z][a-zA-Z0-9_]{0,31}$/;
  var LEVELS = ["everyone", "moderator", "admin", "owner", "developer"];
  var SCOPES = ["user", "channel", "guild", "global"];
  var TYPES = ["string", "number", "boolean", "choice", "snowflake"];
  var LANGS = ["ts", "esm", "cjs"];
  var MAX_COOLDOWN_S = 7 * 24 * 60 * 60;
  var PACKAGE_RANGE = "^0.9.0";
  var SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

  function str(s) {
    return JSON.stringify(String(s));
  }

  function camel(name) {
    return String(name).replace(/[-_]+([a-z0-9])/g, function (_, c) { return c.toUpperCase(); });
  }

  /** Every problem with the options, as readable sentences. Empty when they are fine. */
  function validate(o) {
    var errors = [];
    if (!PLUGIN_NAME.test(o.name || "")) errors.push("Plugin name: start with a letter, then up to 31 lowercase letters, digits or dashes.");
    if (o.description && o.description.length > 100) errors.push("Plugin description: 100 characters at most.");
    var cmds = o.commands || [];
    if (!cmds.length) errors.push("Add at least one command.");
    if (cmds.length > 25) errors.push("25 commands at most in one starter.");
    var seen = {};
    cmds.forEach(function (c, i) {
      var label = "Command " + (i + 1);
      if (!COMMAND_NAME.test(c.name || "")) errors.push(label + ": name must be 1-32 lowercase letters, digits, - or _.");
      else if (seen[c.name]) errors.push(label + ": /" + c.name + " is listed twice.");
      seen[c.name] = true;
      var d = (c.description || "").trim();
      if (d.length < 1 || d.length > 100) errors.push(label + ": description must be 1-100 characters.");
    });
    var cd = Number(o.cooldownSeconds);
    if (!(cd >= 0 && cd <= MAX_COOLDOWN_S) || Math.round(cd * 1000) !== cd * 1000) errors.push("Cooldown: 0 to 604800 seconds (7 days).");
    if (SCOPES.indexOf(o.cooldownScope || "user") < 0) errors.push("Cooldown scope: user, channel, guild or global.");
    if (LEVELS.indexOf(o.level || "everyone") < 0) errors.push("Permission level: " + LEVELS.join(", ") + ".");
    if (LANGS.indexOf(o.language || "ts") < 0) errors.push("Language: ts, esm or cjs.");
    if (!SEMVER.test(o.version || "1.0.0")) errors.push("Plugin version: three numbers like 1.0.0.");
    var keys = {};
    (o.fields || []).forEach(function (f, i) {
      var label = "Config field " + (i + 1);
      if (!CONFIG_KEY.test(f.key || "")) errors.push(label + ": key must start with a letter and use letters, digits or _ (32 at most).");
      else if (keys[f.key]) errors.push(label + ": " + f.key + " is listed twice.");
      keys[f.key] = true;
      if (TYPES.indexOf(f.type) < 0) errors.push(label + ": unknown type.");
      if (f.type === "number" && !isFinite(Number(f.default))) errors.push(label + ": the default must be a number.");
      if (f.type === "snowflake" && f.default && !/^\d{17,20}$/.test(String(f.default))) errors.push(label + ": the default must be empty or a Discord id (17-20 digits).");
      if (f.type === "choice") {
        var choices = choiceList(f);
        if (!choices.length) errors.push(label + ": list at least one choice, separated by commas.");
        else if (f.default && choices.indexOf(String(f.default)) < 0) errors.push(label + ": the default must be one of the choices.");
      }
    });
    return errors;
  }

  function choiceList(f) {
    var out = [];
    String(f.choices || "").split(",").forEach(function (c) {
      c = c.trim();
      if (c && out.indexOf(c) < 0) out.push(c);
    });
    return out;
  }

  function fieldCode(f) {
    switch (f.type) {
      case "number": return "field.number(" + Number(f.default || 0) + ")";
      case "boolean": return "field.boolean(" + (f.default === true || f.default === "true" ? "true" : "false") + ")";
      case "snowflake": return f.default ? "field.snowflake(" + str(f.default) + ")" : "field.snowflake()";
      case "choice": {
        var c = choiceList(f);
        return "field.choice([" + c.map(str).join(", ") + "], " + str(f.default || c[0]) + ")";
      }
      default: return "field.string(" + str(f.default == null ? "" : f.default) + ", { maxLength: 200 })";
    }
  }

  /**
   * The plugin file for these options. Throws an Error listing every problem
   * when the options would not pass the framework's own checks.
   */
  function generate(input) {
    var o = normalize(input);
    var errors = validate(o);
    if (errors.length) throw new Error(errors.join("\n"));
    var cjs = o.language === "cjs";
    var js = o.language !== "ts";
    var id = camel(o.name);
    var hasConfig = o.fields.length > 0;
    var gate = [];
    if (o.level !== "everyone") gate.push("level: " + str(o.level) + ",");
    var ms = Math.round(o.cooldownSeconds * 1000);
    if (ms > 0) gate.push(o.cooldownScope === "user" ? "cooldown: " + ms + ", // ms per user" : "cooldown: { ms: " + ms + ", scope: " + str(o.cooldownScope) + " },");
    if (o.guildOnly) gate.push("guildOnly: true,");

    var imports = ["definePlugin"];
    if (hasConfig) imports.push("field");
    var djs = o.button ? ["ButtonBuilder", "ButtonStyle", "ComponentType", "MessageFlags"] : [];

    var L = [];
    L.push("// " + o.name + ": generated with the MythicalPluginMk3 plugin starter (mythicalpluginmk3 " + PACKAGE_RANGE + ").");
    if (cjs) {
      if (djs.length) L.push("const { " + djs.join(", ") + " } = require(\"discord.js\");");
      L.push("const { " + imports.join(", ") + " } = require(\"mythicalpluginmk3\");");
    } else {
      if (djs.length) L.push("import { " + djs.join(", ") + " } from \"discord.js\";");
      L.push("import { " + imports.join(", ") + " } from \"mythicalpluginmk3\";");
    }
    L.push("");

    var summary = o.fields.map(function (f) { return f.key + ": ${String(ctx.config." + f.key + ")}"; }).join(", ");
    var text = function (c) { return "`/" + c.name + " works" + (summary ? " (" + summary + ")" : "") + ".`"; };

    if (js) L.push("/** @type {import(\"mythicalpluginmk3\").Plugin} */");
    L.push((cjs ? "const " : "export const ") + id + "Plugin = definePlugin({");
    L.push("  name: " + str(o.name) + ",");
    L.push("  version: " + str(o.version) + ", // other plugins can require a range of it: dependsOn: [" + str(o.name + "@^" + o.version.split(".")[0] + "." + o.version.split(".")[1]) + "]");
    if (o.description) L.push("  description: " + str(o.description) + ",");
    if (hasConfig) {
      L.push("  // Per-guild config: every server gets these defaults until it saves its own.");
      L.push("  config: {");
      o.fields.forEach(function (f) { L.push("    " + f.key + ": " + fieldCode(f) + ","); });
      L.push("  },");
    }
    L.push("  commands: [");
    o.commands.forEach(function (c, i) {
      L.push("    {");
      L.push("      name: " + str(c.name) + ",");
      L.push("      description: " + str(c.description.trim()) + ",");
      gate.forEach(function (g) { L.push("      " + g); });
      if (js) L.push("      /** @param {import(\"mythicalpluginmk3\").CommandContext} ctx */");
      L.push("      async run(ctx) {");
      if (o.button && i === 0) {
        L.push("        const again = new ButtonBuilder()");
        L.push("          .setCustomId(ctx.customId(\"again\", ctx.userId)) // versioned: <prefix>:" + o.name + ":again:v1:<user id>");
        L.push("          .setLabel(\"Again\")");
        L.push("          .setStyle(ButtonStyle.Secondary);");
        L.push("        await ctx.interaction.reply({");
        L.push("          content: " + text(c) + ",");
        L.push("          components: [{ type: ComponentType.ActionRow, components: [again] }],");
        L.push("          flags: MessageFlags.Ephemeral,");
        L.push("        });");
      } else {
        L.push("        await ctx.replyPrivately(" + text(c) + ");");
      }
      L.push("      },");
      L.push("    },");
    });
    L.push("  ],");
    if (o.button) {
      L.push("  components: [");
      L.push("    {");
      L.push("      // Bump version when the arguments change meaning; list old versions in accepts.");
      L.push("      name: \"again\",");
      L.push("      version: 1,");
      L.push("      label: " + str("/" + o.commands[0].name) + ",");
      L.push("      ownerArg: 0, // only the user in argument 0 may press it");
      if (js) L.push("      /** @param {import(\"mythicalpluginmk3\").ComponentContext} ctx */");
      L.push("      async run(ctx) {");
      L.push("        await ctx.replyPrivately(\"Pressed again.\");");
      L.push("      },");
      L.push("    },");
      L.push("  ],");
    }
    L.push("  onLoad(ctx) {");
    L.push("    // ctx.log is scoped to the plugin: lines start with [" + o.name + "].");
    L.push("    ctx.log.info(\"loaded\");");
    if (o.timer) {
      L.push("    // Scoped resources come off by themselves on unload, reload and disable: no onUnload needed.");
      L.push("    ctx.setInterval(() => ctx.log.debug(\"still here\"), 60 * 60 * 1000);");
      L.push("    ctx.on(\"guildCreate\", (guild) => ctx.log.info(`joined ${guild.name}`));");
    }
    L.push("  },");
    L.push("  // Called when one of this plugin's handlers throws; the framework still logs it and answers the member.");
    L.push("  onError(ctx, error, info) {");
    L.push("    ctx.log.warn(`${info.where} failed`, error);");
    L.push("  },");
    L.push("});");
    if (cjs) {
      L.push("");
      L.push("module.exports = { " + id + "Plugin };");
    }
    L.push("");
    return L.join("\n");
  }

  function normalize(input) {
    var o = input || {};
    return {
      name: String(o.name || "").trim(),
      description: String(o.description || "").trim(),
      commands: (o.commands || []).map(function (c) { return { name: String(c.name || "").trim(), description: String(c.description || "").trim() }; }),
      cooldownSeconds: o.cooldownSeconds === undefined || o.cooldownSeconds === "" ? 0 : Number(o.cooldownSeconds),
      cooldownScope: o.cooldownScope || "user",
      level: o.level || "everyone",
      guildOnly: !!o.guildOnly,
      button: !!o.button,
      timer: o.timer === undefined ? true : !!o.timer,
      version: String(o.version || "1.0.0").trim(),
      fields: (o.fields || []).map(function (f) { return { key: String(f.key || "").trim(), type: f.type || "string", default: f.default, choices: f.choices }; }),
      language: o.language || "ts",
    };
  }

  /** File name for the download: greet.ts, greet.mjs or greet.js. */
  function fileName(input) {
    var o = normalize(input);
    var ext = o.language === "ts" ? ".ts" : o.language === "esm" ? ".mjs" : ".js";
    return (PLUGIN_NAME.test(o.name) ? o.name : "plugin") + ext;
  }

  /** How to hand the plugin to the framework, in the same language. */
  function usage(input) {
    var o = normalize(input);
    var id = camel(o.name || "plugin") + "Plugin";
    var file = "./plugins/" + (o.name || "plugin") + (o.language === "esm" ? ".mjs" : o.language === "cjs" ? ".js" : "");
    var head = o.language === "cjs"
      ? "const { MemoryConfigStore, createFramework } = require(\"mythicalpluginmk3\");\nconst { " + id + " } = require(" + str(file) + ");"
      : "import { MemoryConfigStore, createFramework } from \"mythicalpluginmk3\";\nimport { " + id + " } from " + str(file) + ";";
    return head + "\n\nconst framework = createFramework({\n  branding: { name: \"My Bot\" },\n  store: new MemoryConfigStore(),\n  plugins: [" + id + "],\n});\n";
  }

  /** A node:test file for the plugin, using the createTestHarness from the /testing subpath. */
  function testFile(input) {
    var o = normalize(input);
    var errors = validate(o);
    if (errors.length) throw new Error(errors.join("\n"));
    var cjs = o.language === "cjs";
    var id = camel(o.name) + "Plugin";
    var file = "./" + o.name + (o.language === "esm" ? ".mjs" : o.language === "cjs" ? ".js" : "");
    var first = o.commands[0];
    var testImports = o.level === "owner" || o.level === "developer" ? "createTestHarness, TEST_IDS" : "createTestHarness";
    var L = [];
    L.push("// Run with: node --test" + (o.language === "ts" ? " --import tsx" : "") + " " + testFileName(o));
    if (cjs) {
      L.push("const test = require(\"node:test\");");
      L.push("const assert = require(\"node:assert/strict\");");
      L.push("const { " + testImports + " } = require(\"mythicalpluginmk3/testing\");");
      L.push("const { " + id + " } = require(" + str(file) + ");");
    } else {
      L.push("import test from \"node:test\";");
      L.push("import assert from \"node:assert/strict\";");
      L.push("import { " + testImports + " } from \"mythicalpluginmk3/testing\";");
      L.push("import { " + id + " } from " + str(file) + ";");
    }
    L.push("");
    L.push("test(" + str("/" + first.name + " answers") + ", async () => {");
    // The harness's default member is TEST_IDS.user; give it the level the commands need.
    var dev = o.level === "developer";
    L.push("  const h = await createTestHarness({ plugins: [" + id + "]" + (dev ? ", botOwnerIds: [TEST_IDS.user]" : "") + " });");
    var who = {
      everyone: "",
      moderator: ", { permissions: 1n << 13n } // ManageMessages",
      admin: ", { permissions: 1n << 5n } // ManageGuild",
      owner: ", { guildOwnerId: TEST_IDS.user }",
      developer: "",
    }[o.level];
    var call = "h.command(" + str(first.name) + who.replace(/ \/\/.*$/, "") + ")";
    L.push("  const res = await " + call + ";" + (/ \/\/ /.test(who) ? " //" + who.split("//")[1] : ""));
    L.push("  assert.equal(res.error, undefined);");
    L.push("  assert.match(res.lastReply ?? \"\", /works/);");
    L.push("  assert.equal(h.framework.health().ok, true);");
    L.push("  await h.dispose();");
    L.push("});");
    L.push("");
    return L.join("\n");
  }

  function testFileName(input) {
    var o = normalize(input);
    var base = PLUGIN_NAME.test(o.name) ? o.name : "plugin";
    return base + ".test" + (o.language === "ts" ? ".ts" : o.language === "esm" ? ".mjs" : ".js");
  }

  return { generate: generate, testFile: testFile, testFileName: testFileName, validate: function (o) { return validate(normalize(o)); }, fileName: fileName, usage: usage, LEVELS: LEVELS, SCOPES: SCOPES, TYPES: TYPES };
});

// ---- the generator page (only runs in a browser, on generator.html)
(function () {
  if (typeof document === "undefined") return;
  var form = document.getElementById("gen-form");
  if (!form || !window.MPM3Generator) return;
  var G = window.MPM3Generator;
  var out = document.getElementById("gen-output");
  var errBox = document.getElementById("gen-errors");
  var useOut = document.getElementById("gen-usage");
  var testOut = document.getElementById("gen-test");
  var testLabel = document.getElementById("gen-test-name");
  var fileLabel = document.getElementById("gen-filename");
  var cmdList = document.getElementById("gen-commands");
  var fieldList = document.getElementById("gen-fields");
  var download = document.getElementById("gen-download");
  var copy = document.getElementById("gen-copy");
  var current = "";

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (k) { e.appendChild(k); });
    return e;
  }
  var uid = 0;
  function labelled(labelText, input) {
    var id = "g" + (++uid);
    input.id = id;
    return el("div", { class: "gen-cell" }, [el("label", { for: id, text: labelText }), input]);
  }
  function removeBtn(row, what) {
    var b = el("button", { type: "button", class: "icon-btn gen-remove", "aria-label": "Remove " + what });
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    b.addEventListener("click", function () { row.parentNode.removeChild(row); update(); });
    return b;
  }
  function addCommand(name, desc) {
    var row = el("li", { class: "gen-row" });
    var n = el("input", { type: "text", "data-k": "name", value: name || "", autocomplete: "off", spellcheck: "false", maxlength: "32" });
    var d = el("input", { type: "text", "data-k": "description", value: desc || "", autocomplete: "off", maxlength: "100" });
    row.appendChild(labelled("Command name", n));
    row.appendChild(labelled("Description", d));
    row.appendChild(removeBtn(row, "command"));
    cmdList.appendChild(row);
    return n;
  }
  function addField(key, type, def, choices) {
    var row = el("li", { class: "gen-row gen-field" });
    var k = el("input", { type: "text", "data-k": "key", value: key || "", autocomplete: "off", spellcheck: "false", maxlength: "32" });
    var t = el("select", { "data-k": "type" });
    G.TYPES.forEach(function (x) { var op = el("option", { value: x, text: x }); if (x === (type || "string")) op.selected = true; t.appendChild(op); });
    var d = el("input", { type: "text", "data-k": "default", value: def == null ? "" : String(def), autocomplete: "off" });
    var c = el("input", { type: "text", "data-k": "choices", value: choices || "", autocomplete: "off", placeholder: "a, b, c" });
    var cCell = labelled("Choices", c);
    function sync() { cCell.hidden = t.value !== "choice"; }
    t.addEventListener("change", sync); sync();
    row.appendChild(labelled("Key", k));
    row.appendChild(labelled("Type", t));
    row.appendChild(labelled("Default", d));
    row.appendChild(cCell);
    row.appendChild(removeBtn(row, "config field"));
    fieldList.appendChild(row);
    return k;
  }
  function read() {
    var v = function (id) { return document.getElementById(id); };
    var rows = function (list) {
      return Array.prototype.map.call(list.children, function (li) {
        var o = {};
        Array.prototype.forEach.call(li.querySelectorAll("[data-k]"), function (i) { o[i.getAttribute("data-k")] = i.value; });
        return o;
      });
    };
    var lang = form.querySelector('input[name="gen-lang"]:checked');
    return {
      name: v("gen-name").value,
      description: v("gen-desc").value,
      commands: rows(cmdList),
      cooldownSeconds: v("gen-cooldown").value,
      cooldownScope: v("gen-scope").value,
      level: v("gen-level").value,
      guildOnly: v("gen-guildonly").checked,
      button: v("gen-button").checked,
      timer: v("gen-timer").checked,
      version: v("gen-version").value,
      fields: rows(fieldList).map(function (f) { return { key: f.key, type: f.type, default: f.type === "boolean" ? String(f["default"]).trim().toLowerCase() === "true" : f["default"], choices: f.choices }; }),
      language: lang ? lang.value : "ts",
    };
  }
  function update() {
    var o = read();
    var errors = G.validate(o);
    errBox.innerHTML = "";
    if (errors.length) {
      errBox.hidden = false;
      errBox.appendChild(el("p", { text: "Fix these to update the file:" }));
      var ul = el("ul");
      errors.forEach(function (e) { ul.appendChild(el("li", { text: e })); });
      errBox.appendChild(ul);
      download.disabled = true;
      copy.disabled = true;
      current = "";
      return;
    }
    errBox.hidden = true;
    download.disabled = false;
    copy.disabled = false;
    current = G.generate(o);
    var lang = o.language === "ts" ? "ts" : "js";
    out.className = "language-" + lang;
    out.textContent = current;
    useOut.className = "language-" + lang;
    useOut.textContent = G.usage(o);
    if (testOut) { testOut.className = "language-" + lang; testOut.textContent = G.testFile(o); testLabel.textContent = G.testFileName(o); }
    if (window.MPM3Site) { window.MPM3Site.paint(out); window.MPM3Site.paint(useOut); if (testOut) window.MPM3Site.paint(testOut); }
    fileLabel.textContent = G.fileName(o);
  }
  document.getElementById("gen-add-cmd").addEventListener("click", function () { addCommand("", "").focus(); update(); });
  document.getElementById("gen-add-field").addEventListener("click", function () { addField("", "string", "").focus(); update(); });
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  form.addEventListener("submit", function (e) { e.preventDefault(); });
  copy.addEventListener("click", function () {
    if (!current || !window.MPM3Site) return;
    window.MPM3Site.copy(current, copy);
  });
  download.addEventListener("click", function (e) {
    e.preventDefault();
    if (!current) return;
    var blob = new Blob([current], { type: "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = G.fileName(read());
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  });
  addCommand("hello", "Say hello with this server's greeting");
  addField("greeting", "string", "Hello");
  addField("mentionUser", "boolean", "false");
  update();
})();
