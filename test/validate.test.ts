import { test } from "node:test";
import assert from "node:assert/strict";
import { DefinitionError, FRAMEWORK_NAME, PluginRegistry, definePlugin, field, validatePlugin, type CommandDefinition, type Plugin } from "../src";

const run = () => Promise.resolve();

function plugin(def: Partial<Parameters<typeof definePlugin>[0]> & { name: string }): Plugin {
  return definePlugin(def as Parameters<typeof definePlugin>[0]);
}

test("a valid plugin has no issues", () => {
  const p = plugin({
    name: "info",
    config: { enabled: field.boolean(true) },
    commands: [{ name: "ping", description: "Pong", run, cooldown: { ms: 1500, scope: "channel" }, level: "moderator" }],
    components: [{ name: "refresh", version: 2, accepts: [1], ownerArg: 0, run }],
    events: { guildCreate: () => undefined },
    onLoad: () => undefined,
  });
  assert.deepEqual(validatePlugin(p), []);
});

test("every problem in a plugin is reported, not just the first", () => {
  const bad = plugin({
    name: "Info Plugin",
    config: { broken: { kind: "x" } as never },
    commands: [
      { name: "Ping", description: "", run },
      { name: "both", description: "x", run, subcommands: [{ name: "a", description: "a", run }] },
      { name: "neither", description: "x" },
      { name: "dupe", description: "x", run },
      { name: "dupe", description: "x", run, level: "boss" as never, cooldown: -1 },
      { name: "subs", description: "x", subcommands: [{ name: "a", description: "a", run }, { name: "a", description: "a", run }] },
    ] as CommandDefinition[],
    components: [
      { name: "go", version: 1, accepts: [1], run },
      { name: "go", version: 0, run },
    ],
    events: { messageCreate: "nope" as never },
  });
  const issues = validatePlugin(bad);
  const text = issues.map((i) => `${i.path}: ${i.message}`).join("\n");
  for (const expected of [
    /plugin Info Plugin: name must start/,
    /config broken: is not a field/,
    /command Ping: name must be/,
    /command Ping: description must be/,
    /command both: set either run or subcommands/,
    /command neither: needs a run function/,
    /command dupe: duplicate command name/,
    /command dupe > level/,
    /command dupe > cooldown/,
    /subcommand a: duplicate subcommand name/,
    /component go: accepts lists version 1/,
    /component go: version must be/,
    /component go: duplicate component name/,
    /event messageCreate: handler must be a function/,
  ]) {
    assert.match(text, expected);
  }
});

test("something not made with definePlugin is rejected", () => {
  assert.deepEqual(validatePlugin({ name: "x" }), [{ path: "plugin", message: "not created with definePlugin()" }]);
});

test("the registry throws one error listing every plugin's problems", () => {
  const a = plugin({ name: "a", commands: [{ name: "x", description: "" , run }] });
  const b = plugin({ name: "b", commands: [{ name: "y", description: "y" }] });
  assert.throws(() => new PluginRegistry([a, b]), (err: unknown) => {
    assert.ok(err instanceof DefinitionError);
    assert.equal(err.issues.length, 2);
    assert.match(err.message, /2 problems/);
    assert.ok(err.message.includes(`[${FRAMEWORK_NAME}]`), err.message);
    return true;
  });
});

test("the registry rejects a plugin name or command name used twice", () => {
  const one = plugin({ name: "one", commands: [{ name: "ping", description: "p", run }] });
  const two = plugin({ name: "two", commands: [{ name: "ping", description: "p", run }] });
  assert.throws(() => new PluginRegistry([one, two]), /plugin two > command ping: \/ping is defined by both plugin one and plugin two/);
  assert.throws(() => new PluginRegistry([one, plugin({ name: "one" })]), /plugin one: the name is used by entries 1 and 2 of the plugin list/);
  assert.throws(
    () => new PluginRegistry([one], { reservedCommands: ["help", "ping"] }),
    /\/ping is defined by plugin one and by the host bot \(reservedCommands\)/,
  );
  assert.doesNotThrow(() => new PluginRegistry([one], { reservedCommands: ["help"] }));
});

test("the registry resolves commands, subcommands and components", () => {
  const p = plugin({
    name: "tags",
    commands: [
      { name: "tag", description: "t", subcommands: [{ name: "add", description: "a", run }, { name: "list", description: "l", run }] },
      { name: "tags", description: "t", run },
    ],
    components: [{ name: "page", version: 1, run }],
  });
  const r = new PluginRegistry([p]);
  assert.equal(r.resolve("tag", "add")?.path, "tag add");
  assert.equal(r.resolve("tag", "nope"), null);
  assert.equal(r.resolve("tag", null), null);
  assert.equal(r.resolve("tags", null)?.subcommand, null);
  assert.equal(r.resolve("unknown", null), null);
  assert.ok(r.component("tags", "page"));
  assert.deepEqual(r.commandNames().sort(), ["tag", "tags"]);
});
