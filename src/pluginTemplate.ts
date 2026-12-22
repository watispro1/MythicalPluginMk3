/**
 * Templates for the `mythical` CLI. Pure string builders with no file system
 * calls, so tests can check their output directly. The generated plugin uses
 * the same public API and rules the framework validates at startup.
 */
import { FRAMEWORK_NAME } from "./meta";
import { PLUGIN_NAME } from "./validate";

export type PluginTemplateLanguage = "ts" | "esm" | "cjs";

export interface PluginTemplateOptions {
  readonly name: string;
  readonly language?: PluginTemplateLanguage;
  readonly description?: string;
  readonly version?: string;
}

export interface GeneratedFile {
  readonly path: string;
  readonly content: string;
}

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function camelCase(name: string): string {
  return name.replace(/[-_]+([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

/** Problems with the options, as readable sentences. Empty when they are fine. */
function checkPluginTemplate(options: PluginTemplateOptions): string[] {
  const issues: string[] = [];
  if (!PLUGIN_NAME.test(options.name)) {
    issues.push("Plugin name: start with a letter, then up to 31 lowercase letters, digits or dashes.");
  }
  const version = options.version ?? "1.0.0";
  if (!SEMVER.test(version)) issues.push("Plugin version: use three numbers like 1.0.0.");
  const description = options.description ?? `Runs the ${options.name} command.`;
  if (description.length < 1 || description.length > 100) issues.push("Plugin description: 1 to 100 characters.");
  return issues;
}

function pluginFileExtension(language: PluginTemplateLanguage = "ts"): string {
  return language === "ts" ? "ts" : language === "esm" ? "mjs" : "js";
}

export function pluginFileName(name: string, language: PluginTemplateLanguage = "ts"): string {
  return `${name}.${pluginFileExtension(language)}`;
}

export function pluginTestFileName(name: string, language: PluginTemplateLanguage = "ts"): string {
  return `${name}.test.${pluginFileExtension(language)}`;
}

/** The plugin file for `options`. Throws an Error listing every problem when the options are bad. */
export function generatePluginSource(options: PluginTemplateOptions): string {
  const errors = checkPluginTemplate(options);
  if (errors.length) throw new Error(errors.join("\n"));
  const language = options.language ?? "ts";
  const description = options.description ?? `Runs the ${options.name} command.`;
  const version = options.version ?? "1.0.0";
  const id = camelCase(options.name);
  const pkg = JSON.stringify(FRAMEWORK_NAME);
  const name = JSON.stringify(options.name);
  const reply = JSON.stringify(`${options.name} is ready.`);
  const commandDescription = JSON.stringify(description);
  const js = language !== "ts";
  const lines: string[] = [];
  if (language === "cjs") {
    lines.push(`const { definePlugin } = require(${pkg});`, "");
  } else {
    lines.push(`import { definePlugin } from ${pkg};`, "");
  }
  lines.push(`// Plugin ${options.name}. Commands are validated at startup by definePlugin().`);
  if (js) lines.push(`/** @type {import(${pkg}).Plugin} */`);
  lines.push(
    `${language === "cjs" ? "const" : "export const"} ${id}Plugin = definePlugin({`,
    `  name: ${name},`,
    `  version: ${JSON.stringify(version)},`,
    "  commands: [",
    "    {",
    `      name: ${name},`,
    `      description: ${commandDescription},`,
    ...(js ? [`      /** @param {import(${pkg}).CommandContext} ctx */`] : []),
    "      async run(ctx) {",
    `        await ctx.interaction.reply(${reply});`,
    "      },",
    "    },",
    "  ],",
    "});",
    "",
  );
  if (language === "cjs") lines.push(`module.exports = { ${id}Plugin };`, "");
  return lines.join("\n");
}

/** A node:test file that runs the generated plugin's command through the test harness. */
export function generatePluginTestSource(options: PluginTemplateOptions): string {
  const errors = checkPluginTemplate(options);
  if (errors.length) throw new Error(errors.join("\n"));
  const language = options.language ?? "ts";
  const id = camelCase(options.name);
  const testing = JSON.stringify(`${FRAMEWORK_NAME}/testing`);
  const reply = JSON.stringify(`${options.name} is ready.`);
  const modulePath = JSON.stringify(`./${pluginFileName(options.name, language)}`);
  const lines: string[] = [];
  if (language === "cjs") {
    lines.push(
      'const { test } = require("node:test");',
      'const assert = require("node:assert/strict");',
      `const { createTestHarness } = require(${testing});`,
      `const { ${id}Plugin } = require(${modulePath});`,
    );
  } else {
    lines.push(
      'import { test } from "node:test";',
      'import assert from "node:assert/strict";',
      `import { createTestHarness } from ${testing};`,
      `import { ${id}Plugin } from ${modulePath};`,
    );
  }
  lines.push(
    "",
    `test("${options.name} command replies", async () => {`,
    `  const h = await createTestHarness({ plugins: [${id}Plugin] });`,
    "  try {",
    `    const res = await h.command(${JSON.stringify(options.name)});`,
    `    assert.equal(res.lastReply, ${reply});`,
    "  } finally {",
    "    await h.dispose();",
    "  }",
    "});",
    "",
  );
  return lines.join("\n");
}
