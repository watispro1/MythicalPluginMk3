"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pluginFileName = pluginFileName;
exports.pluginTestFileName = pluginTestFileName;
exports.generatePluginSource = generatePluginSource;
exports.generatePluginTestSource = generatePluginTestSource;
/**
 * Templates for the `mythical` CLI. Pure string builders with no file system
 * calls, so tests can check their output directly. The generated plugin uses
 * the same public API and rules the framework validates at startup.
 */
const meta_1 = require("./meta");
const validate_1 = require("./validate");
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
function camelCase(name) {
    return name.replace(/[-_]+([a-z0-9])/g, (_, c) => c.toUpperCase());
}
/** Problems with the options, as readable sentences. Empty when they are fine. */
function checkPluginTemplate(options) {
    const issues = [];
    if (!validate_1.PLUGIN_NAME.test(options.name)) {
        issues.push("Plugin name: start with a letter, then up to 31 lowercase letters, digits or dashes.");
    }
    const version = options.version ?? "1.0.0";
    if (!SEMVER.test(version))
        issues.push("Plugin version: use three numbers like 1.0.0.");
    const description = options.description ?? `Runs the ${options.name} command.`;
    if (description.length < 1 || description.length > 100)
        issues.push("Plugin description: 1 to 100 characters.");
    return issues;
}
function pluginFileExtension(language = "ts") {
    return language === "ts" ? "ts" : language === "esm" ? "mjs" : "js";
}
function pluginFileName(name, language = "ts") {
    return `${name}.${pluginFileExtension(language)}`;
}
function pluginTestFileName(name, language = "ts") {
    return `${name}.test.${pluginFileExtension(language)}`;
}
/** The plugin file for `options`. Throws an Error listing every problem when the options are bad. */
function generatePluginSource(options) {
    const errors = checkPluginTemplate(options);
    if (errors.length)
        throw new Error(errors.join("\n"));
    const language = options.language ?? "ts";
    const description = options.description ?? `Runs the ${options.name} command.`;
    const version = options.version ?? "1.0.0";
    const id = camelCase(options.name);
    const pkg = JSON.stringify(meta_1.FRAMEWORK_NAME);
    const name = JSON.stringify(options.name);
    const reply = JSON.stringify(`${options.name} is ready.`);
    const commandDescription = JSON.stringify(description);
    const js = language !== "ts";
    const lines = [];
    if (language === "cjs") {
        lines.push(`const { definePlugin } = require(${pkg});`, "");
    }
    else {
        lines.push(`import { definePlugin } from ${pkg};`, "");
    }
    lines.push(`// Plugin ${options.name}. Commands are validated at startup by definePlugin().`);
    if (js)
        lines.push(`/** @type {import(${pkg}).Plugin} */`);
    lines.push(`${language === "cjs" ? "const" : "export const"} ${id}Plugin = definePlugin({`, `  name: ${name},`, `  version: ${JSON.stringify(version)},`, "  commands: [", "    {", `      name: ${name},`, `      description: ${commandDescription},`, ...(js ? [`      /** @param {import(${pkg}).CommandContext} ctx */`] : []), "      async run(ctx) {", `        await ctx.interaction.reply(${reply});`, "      },", "    },", "  ],", "});", "");
    if (language === "cjs")
        lines.push(`module.exports = { ${id}Plugin };`, "");
    return lines.join("\n");
}
/** A node:test file that runs the generated plugin's command through the test harness. */
function generatePluginTestSource(options) {
    const errors = checkPluginTemplate(options);
    if (errors.length)
        throw new Error(errors.join("\n"));
    const language = options.language ?? "ts";
    const id = camelCase(options.name);
    const testing = JSON.stringify(`${meta_1.FRAMEWORK_NAME}/testing`);
    const reply = JSON.stringify(`${options.name} is ready.`);
    const modulePath = JSON.stringify(`./${pluginFileName(options.name, language)}`);
    const lines = [];
    if (language === "cjs") {
        lines.push('const { test } = require("node:test");', 'const assert = require("node:assert/strict");', `const { createTestHarness } = require(${testing});`, `const { ${id}Plugin } = require(${modulePath});`);
    }
    else {
        lines.push('import { test } from "node:test";', 'import assert from "node:assert/strict";', `import { createTestHarness } from ${testing};`, `import { ${id}Plugin } from ${modulePath};`);
    }
    lines.push("", `test("${options.name} command replies", async () => {`, `  const h = await createTestHarness({ plugins: [${id}Plugin] });`, "  try {", `    const res = await h.command(${JSON.stringify(options.name)});`, `    assert.equal(res.lastReply, ${reply});`, "  } finally {", "    await h.dispose();", "  }", "});", "");
    return lines.join("\n");
}
