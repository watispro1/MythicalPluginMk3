import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPatch, defaultsOf, field, resolveConfig, type ConfigOf } from "../src";

const schema = {
  enabled: field.boolean(true),
  limit: field.number(5, { min: 1, max: 10, integer: true }),
  greeting: field.string("hi", { maxLength: 10 }),
  mode: field.choice(["soft", "hard"], "soft"),
  channel: field.snowflake(),
  words: field.list(field.string("", { maxLength: 5 }), [], { max: 3 }),
  roles: field.record(field.number(0), {}, { keyPattern: /^\d{17,20}$/ }),
};

test("fields accept good values and explain bad ones", () => {
  assert.deepEqual(schema.limit.parse(7), { ok: true, value: 7 });
  assert.equal(schema.limit.parse(7.5).ok, false);
  assert.equal(schema.limit.parse(0).ok, false);
  assert.equal(schema.limit.parse(Number.NaN).ok, false);
  assert.equal(schema.greeting.parse("x".repeat(11)).ok, false);
  assert.equal(schema.mode.parse("hard").ok, true);
  assert.match((schema.mode.parse("other") as { error: string }).error, /soft, hard/);
  assert.equal(schema.channel.parse(null).ok, true);
  assert.equal(schema.channel.parse("123").ok, false);
  assert.equal(schema.channel.parse("123456789012345678").ok, true);
  assert.equal(schema.words.parse(["a", "b", "c", "d"]).ok, false);
  assert.match((schema.words.parse(["ok", "toolong"]) as { error: string }).error, /entry 2/);
  assert.equal(schema.enabled.parse("true").ok, false);
});

test("record fields refuse keys that would be unsafe in Mongo or on an object", () => {
  for (const key of ["$where", "a.b", "__proto__", "constructor", ""]) {
    assert.equal(field.record(field.number(0)).parse({ [key]: 1 }).ok, false, key);
  }
  assert.equal(schema.roles.parse({ "123456789012345678": 3 }).ok, true);
  assert.equal(schema.roles.parse({ notanid: 3 }).ok, false);
  assert.equal(schema.roles.parse([]).ok, false);
});

test("a field with an invalid default throws at definition time", () => {
  assert.throws(() => field.number(50, { max: 10 }), /Default for number field is invalid/);
  assert.throws(() => field.choice(["a", "b"], "c" as "a"), /invalid/);
});

test("resolveConfig fills defaults, keeps good values and reports bad or unknown ones", () => {
  const resolved = resolveConfig(schema, { limit: 9, greeting: 42, extra: true });
  assert.equal(resolved.values.limit, 9);
  assert.equal(resolved.values.greeting, "hi");
  assert.equal(resolved.values.enabled, true);
  assert.deepEqual(resolved.issues.map((i) => i.path).sort(), ["extra", "greeting"]);
  assert.ok(Object.isFrozen(resolved.values));
  assert.deepEqual(resolveConfig(schema, null).values, defaultsOf(schema));
  assert.deepEqual(resolveConfig(schema, null).issues, []);
});

test("checkPatch reports unknown, unsafe and invalid keys together", () => {
  const { values, issues } = checkPatch(schema, { limit: 2, nope: 1, $set: 1, mode: "loud" });
  assert.deepEqual(values, { limit: 2 });
  assert.deepEqual(issues.map((i) => i.path).sort(), ["$set", "mode", "nope"]);
});

test("ConfigOf gives handlers real types", () => {
  type C = ConfigOf<typeof schema>;
  const c: C = defaultsOf(schema);
  const limit: number = c.limit;
  const mode: "soft" | "hard" = c.mode;
  const channel: string | null = c.channel;
  assert.equal(limit + (mode === "soft" ? 0 : 1), 5);
  assert.equal(channel, null);
});
