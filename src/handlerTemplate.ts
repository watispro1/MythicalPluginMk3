/**
 * Templates for standalone commands, components, context menus and events,
 * written by `mythical create-command`, `create-component`,
 * `create-context-menu` and `create-event`. Pure string builders, like
 * pluginTemplate.ts.
 */
import { FRAMEWORK_NAME } from "./meta";
import { COMMAND_NAME } from "./validate";

export type HandlerKind = "command" | "component" | "context-menu" | "event";
export type HandlerTemplateLanguage = "ts" | "esm" | "cjs";

export interface HandlerTemplateOptions {
  readonly kind: HandlerKind;
  readonly name: string;
  readonly language?: HandlerTemplateLanguage;
}

const COMPONENT_NAME = /^[a-z0-9-]{1,32}$/;
const EVENT_NAME = /^[a-z][a-zA-Z0-9]{1,40}$/;

function camelCase(name: string): string {
  const cleaned = name
    .replace(/[-_]+([a-zA-Z0-9])/g, (_, c: string) => c.toUpperCase())
    .replace(/[^a-zA-Z0-9]/g, "");
  return cleaned.charAt(0).toLowerCase() + cleaned.slice(1) || "handler";
}

function kebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

/** Display name for a context menu: "inspect-user" becomes "Inspect User". */
function menuTitle(name: string): string {
  return name
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\s+/g, " ")
    .trim();
}

function checkOptions(options: HandlerTemplateOptions): string[] {
  const { kind, name } = options;
  if (typeof name !== "string" || !name) return ["Name is required."];
  if (kind === "command" && !COMMAND_NAME.test(name)) return ["Command name: 1-32 lowercase letters, digits, - or _."];
  if (kind === "component" && !COMPONENT_NAME.test(name)) return ["Component name: 1-32 lowercase letters, digits or -."];
  if (kind === "context-menu" && (name.length > 32 || !menuTitle(name))) return ["Context menu name: 1-32 characters."];
  if (kind === "event" && !EVENT_NAME.test(name)) return ["Event name: a discord.js client event, like guildMemberAdd."];
  if (!kebab(name)) return ["Name has no letters or digits."];
  return [];
}

function extension(language: HandlerTemplateLanguage = "ts"): string {
  return language === "ts" ? "ts" : language === "esm" ? "mjs" : "js";
}

/** File name without the extension, e.g. "greet-user" or "guild-member-add". */
export function handlerBaseName(options: HandlerTemplateOptions): string {
  return kebab(options.name);
}

export function handlerFileName(options: HandlerTemplateOptions): string {
  return `${handlerBaseName(options)}.${extension(options.language)}`;
}

export function handlerTestFileName(options: HandlerTemplateOptions): string {
  return `${handlerBaseName(options)}.test.${extension(options.language)}`;
}

/** The export name the template uses, e.g. pingCommand, pingButton, pingMenu, guildMemberAddEvent. */
function exportName(kind: HandlerKind, name: string): string {
  const id = camelCase(name);
  if (kind === "command") return `${id}Command`;
  if (kind === "component") return `${id}Button`;
  if (kind === "context-menu") return `${id}Menu`;
  return `${id}Event`;
}

/** The handler source file for `options`. Throws an Error listing every problem when the options are bad. */
export function generateHandlerSource(options: HandlerTemplateOptions): string {
  const errors = checkOptions(options);
  if (errors.length) throw new Error(errors.join("\n"));
  const language = options.language ?? "ts";
  const js = language !== "ts";
  const cjs = language === "cjs";
  const pkg = JSON.stringify(FRAMEWORK_NAME);
  const name = JSON.stringify(options.name);
  const exported = exportName(options.kind, options.name);
  const lines: string[] = [];
  const declaration = cjs ? `const ${exported} =` : `export const ${exported} =`;
  const finish = (): string[] => {
    if (cjs) lines.push("", `module.exports = { ${exported} };`);
    lines.push("");
    return lines;
  };

  if (options.kind === "command") {
    lines.push(cjs ? `const { defineCommand } = require(${pkg});` : `import { defineCommand } from ${pkg};`, "");
    lines.push(`// Standalone slash command. Add it to createFramework({ app: { commands: [${exported}] } }).`);
    if (js) lines.push(`/** @type {import(${pkg}).CommandDefinition} */`);
    lines.push(`${declaration} defineCommand({`, `  name: ${name},`, `  description: ${JSON.stringify(`Runs the ${options.name} command.`)},`);
    if (js) lines.push(`  /** @param {import(${pkg}).CommandContext} ctx */`);
    lines.push("  async run(ctx) {", `    await ctx.interaction.reply(${JSON.stringify(`${options.name} is ready.`)});`, "  },", "});");
    return finish().join("\n");
  }

  if (options.kind === "component") {
    lines.push(cjs ? `const { defineComponent } = require(${pkg});` : `import { defineComponent } from ${pkg};`, "");
    lines.push(`// Standalone button/menu handler. Add it to createFramework({ app: { components: [${exported}] } }).`);
    if (js) lines.push(`/** @type {import(${pkg}).ComponentDefinition} */`);
    lines.push(`${declaration} defineComponent({`, `  name: ${name},`, "  version: 1,");
    if (js) lines.push(`  /** @param {import(${pkg}).ComponentContext} ctx */`);
    lines.push("  async run(ctx) {", `    await ctx.replyPrivately(${JSON.stringify(`${options.name} button pressed.`)});`, "  },", "});");
    return finish().join("\n");
  }

  if (options.kind === "context-menu") {
    const title = JSON.stringify(menuTitle(options.name));
    lines.push(cjs ? `const { defineContextMenu } = require(${pkg});` : `import { defineContextMenu } from ${pkg};`, "");
    lines.push(`// Standalone right-click command. Add it to createFramework({ app: { contextMenus: [${exported}] } }).`);
    if (js) lines.push(`/** @type {import(${pkg}).ContextMenuDefinition} */`);
    lines.push(`${declaration} defineContextMenu({`, `  name: ${title},`, '  kind: "user",');
    if (js) lines.push(`  /** @param {import(${pkg}).ContextMenuContext} ctx */`);
    lines.push("  async run(ctx) {", `    await ctx.replyPrivately(${JSON.stringify(`${menuTitle(options.name)} menu used.`)});`, "  },", "});");
    return finish().join("\n");
  }

  lines.push(cjs ? `const { defineEvents } = require(${pkg});` : `import { defineEvents } from ${pkg};`, "");
  lines.push(`// Standalone client event handler. Add it to createFramework({ app: { events: ${exported} } }).`);
  if (js) lines.push(`/** @type {import(${pkg}).PluginEvents} */`);
  lines.push(`${declaration} defineEvents({`);
  if (js) lines.push(`  /** @param {import(${pkg}).EventContext} ctx */`);
  lines.push(`  ${options.name}(ctx) {`, `    ctx.log.info(${JSON.stringify(`${options.name} event received`)});`, "  },", "});");
  return finish().join("\n");
}

/** A node:test file that runs the generated standalone handler through the test harness. */
export function generateHandlerTestSource(options: HandlerTemplateOptions): string {
  const errors = checkOptions(options);
  if (errors.length) throw new Error(errors.join("\n"));
  const language = options.language ?? "ts";
  const cjs = language === "cjs";
  const testing = JSON.stringify(`${FRAMEWORK_NAME}/testing`);
  const exported = exportName(options.kind, options.name);
  const modulePath = JSON.stringify(`./${handlerFileName(options)}`);
  const lines: string[] = [];
  if (cjs) {
    lines.push(
      'const { test } = require("node:test");',
      'const assert = require("node:assert/strict");',
      `const { createTestHarness } = require(${testing});`,
      `const { ${exported} } = require(${modulePath});`,
    );
  } else {
    lines.push(
      'import { test } from "node:test";',
      'import assert from "node:assert/strict";',
      `import { createTestHarness } from ${testing};`,
      `import { ${exported} } from ${modulePath};`,
    );
  }
  lines.push("");
  if (options.kind === "command") {
    lines.push(
      `test("${options.name} command replies", async () => {`,
      `  const h = await createTestHarness({ app: { commands: [${exported}] } });`,
      "  try {",
      `    const res = await h.command(${JSON.stringify(options.name)});`,
      `    assert.equal(res.lastReply, ${JSON.stringify(`${options.name} is ready.`)});`,
      "  } finally {",
      "    await h.dispose();",
      "  }",
      "});",
    );
  } else if (options.kind === "component") {
    lines.push(
      `test("${options.name} component replies", async () => {`,
      `  const h = await createTestHarness({ app: { components: [${exported}] } });`,
      "  try {",
      `    const res = await h.press(h.framework.customId("app", ${JSON.stringify(options.name)}));`,
      `    assert.equal(res.lastReply, ${JSON.stringify(`${options.name} button pressed.`)});`,
      "  } finally {",
      "    await h.dispose();",
      "  }",
      "});",
    );
  } else if (options.kind === "context-menu") {
    lines.push(
      `test("${options.name} context menu replies", async () => {`,
      `  const h = await createTestHarness({ app: { contextMenus: [${exported}] } });`,
      "  try {",
      `    const res = await h.userMenu(${JSON.stringify(menuTitle(options.name))});`,
      `    assert.equal(res.lastReply, ${JSON.stringify(`${menuTitle(options.name)} menu used.`)});`,
      "  } finally {",
      "    await h.dispose();",
      "  }",
      "});",
    );
  } else {
    lines.push(
      `test("${options.name} event is handled", async () => {`,
      `  const h = await createTestHarness({ app: { events: ${exported} } });`,
      "  try {",
      "    // @ts-expect-error: tests emit the event without its real arguments.",
      `    await h.emit(${JSON.stringify(options.name)});`,
      `    assert.ok(h.logs.some((line) => line.message.includes(${JSON.stringify(`${options.name} event received`)})));`,
      "  } finally {",
      "    await h.dispose();",
      "  }",
      "});",
    );
  }
  lines.push("");
  return lines.join("\n");
}
