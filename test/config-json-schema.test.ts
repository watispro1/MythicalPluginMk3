import { test } from "node:test";
import assert from "node:assert/strict";
import { configJsonSchema, field, JSON_SCHEMA_DIALECT } from "../src";

const checkColour = (v: unknown) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? null : "expected a colour like #5865f2");

const schema = {
  enabled: field.boolean(true),
  limit: field.number(5, { min: 1, max: 10, integer: true }),
  ratio: field.number(0.5, { min: 0 }),
  greeting: field.string("hi", { minLength: 1, maxLength: 10, pattern: /^[a-z]+$/ }),
  mode: field.choice(["soft", "hard"], "soft"),
  channel: field.snowflake(),
  words: field.list(field.string("", { maxLength: 5 }), ["hi"], { max: 3 }),
  roles: field.record(field.number(0, { min: 0 }), { "12": 2 }, { keyPattern: /^\d+$/, maxEntries: 5 }),
  note: field.nullable(field.string("x", { minLength: 1 })),
  zero: field.nullable(field.snowflake()),
  optionalMode: field.nullable(field.choice(["a", "b"], "a")),
  colour: field.custom("#5865f2", checkColour),
};

test("configJsonSchema writes a JSON Schema draft 2020-12 object for every field kind", () => {
  const out = configJsonSchema(schema, { title: "Bot config", description: "Per-guild settings" });
  assert.equal(out.$schema, JSON_SCHEMA_DIALECT);
  assert.equal(out.title, "Bot config");
  assert.equal(out.description, "Per-guild settings");
  assert.equal(out.type, "object");
  assert.equal(out.additionalProperties, false);
  const p = out.properties;
  assert.deepEqual(p["enabled"], { type: "boolean", default: true });
  assert.deepEqual(p["limit"], { type: "integer", minimum: 1, maximum: 10, default: 5 });
  assert.deepEqual(p["ratio"], { type: "number", minimum: 0, default: 0.5 });
  assert.deepEqual(p["greeting"], { type: "string", minLength: 1, maxLength: 10, pattern: "^[a-z]+$", default: "hi" });
  assert.deepEqual(p["mode"], { type: "string", enum: ["soft", "hard"], default: "soft" });
  assert.deepEqual(p["channel"], { type: ["string", "null"], pattern: "^\\d{17,20}$", default: null });
  assert.deepEqual(p["words"], { type: "array", items: { type: "string", maxLength: 5 }, maxItems: 3, default: ["hi"] });
  assert.deepEqual(p["roles"], {
    type: "object",
    additionalProperties: { type: "number", minimum: 0 },
    propertyNames: {
      minLength: 1,
      not: { anyOf: [{ pattern: "^\\$" }, { pattern: "\\." }, { enum: ["__proto__", "constructor", "prototype"] }] },
      pattern: "^\\d+$",
    },
    maxProperties: 5,
    default: { "12": 2 },
  });
  assert.deepEqual(p["note"], { type: ["string", "null"], minLength: 1, default: null });
  assert.deepEqual(p["zero"], { type: ["string", "null"], pattern: "^\\d{17,20}$", default: null });
  assert.deepEqual(p["optionalMode"], { type: ["string", "null"], enum: ["a", "b", null], default: null });
  assert.deepEqual(p["colour"], { default: "#5865f2" });
  assert.doesNotThrow(() => JSON.stringify(out));
});

test("configJsonSchema omits options and defaults that JSON cannot carry", () => {
  const out = configJsonSchema({
    callback: field.custom(() => 1, () => null),
    anything: field.nullable(field.custom("x", () => null)),
    notANumber: field.custom(Number.NaN, () => null),
    forever: field.custom(Number.POSITIVE_INFINITY, () => null),
  });
  assert.equal("title" in out, false);
  assert.equal("description" in out, false);
  assert.deepEqual(out.properties["callback"], {});
  assert.deepEqual(out.properties["anything"], { default: null });
  assert.deepEqual(out.properties["notANumber"], {});
  assert.deepEqual(out.properties["forever"], {});
});

test("configJsonSchema keeps its schema valid: limits are whole numbers and nullable choices allow null", () => {
  assert.throws(() => field.list(field.string(""), [], { max: Number.NaN }), TypeError);
  assert.throws(() => field.list(field.string(""), [], { max: 1.5 }), TypeError);
  assert.throws(() => field.list(field.string(""), [], { max: -1 }), TypeError);
  assert.throws(() => field.record(field.string(""), {}, { maxEntries: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => field.string("", { maxLength: 1.5 }), TypeError);
  assert.throws(() => field.string("", { minLength: -1 }), TypeError);
  assert.throws(() => field.number(1, { max: Number.POSITIVE_INFINITY }), TypeError);
  const out = configJsonSchema({ mode: field.nullable(field.choice(["a", "b"], "a")) });
  const p = out.properties["mode"] as { type: string[]; enum: unknown[]; default: unknown };
  assert.ok(p.type.includes("null"));
  assert.ok(p.enum.includes(null));
  assert.ok(p.enum.includes(p.default));
  assert.doesNotThrow(() => JSON.stringify(out));
});

test("configJsonSchema handles an empty schema", () => {
  assert.deepEqual(configJsonSchema({}), { $schema: JSON_SCHEMA_DIALECT, type: "object", properties: {}, additionalProperties: false });
});
