/**
 * A small typed schema for per-guild plugin config. Each field knows its
 * default and how to check a stored value, so a plugin always sees a complete,
 * valid config object even when the stored document is old, partial or was
 * edited by hand.
 */

export type ParseResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

export interface Field<T> {
  readonly kind: string;
  readonly default: T;
  parse(value: unknown): ParseResult<T>;
}

export type ConfigSchema = Readonly<Record<string, Field<unknown>>>;

/** The config object a plugin's handlers receive for a schema. */
export type ConfigOf<S extends ConfigSchema> = { readonly [K in keyof S]: S[K] extends Field<infer T> ? T : never };

const SNOWFLAKE = /^\d{17,20}$/;

/**
 * A copy of `pattern` without the g and y flags. Those make RegExp.test()
 * remember where it stopped, so the same value would pass and fail in turns.
 */
function stateless(pattern: RegExp | undefined): RegExp | undefined {
  if (!pattern) return undefined;
  if (!(pattern instanceof RegExp)) throw new TypeError("pattern must be a RegExp");
  return pattern.global || pattern.sticky ? new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, "")) : pattern;
}

function checkLimits(kind: string, min: number | undefined, max: number | undefined): void {
  for (const [name, value] of [["min", min], ["max", max]] as const) {
    if (value !== undefined && (typeof value !== "number" || Number.isNaN(value))) throw new TypeError(`${kind} field: ${name} must be a number`);
  }
  if (min !== undefined && max !== undefined && min > max) throw new TypeError(`${kind} field: min (${min}) is greater than max (${max})`);
}

function ok<T>(value: T): ParseResult<T> {
  return { ok: true, value };
}

function fail<T>(error: string): ParseResult<T> {
  return { ok: false, error };
}

/** Freezes arrays and plain objects all the way down, so a shared default can't be changed by one guild's handler. */
function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  const proto = Object.getPrototypeOf(value) as unknown;
  if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) return value;
  for (const v of Object.values(value)) deepFreeze(v);
  return Object.freeze(value);
}

function make<T>(kind: string, def: T, parse: (value: unknown) => ParseResult<T>): Field<T> {
  const checked = parse(def);
  if (!checked.ok) throw new TypeError(`Default for ${kind} field is invalid: ${checked.error}`);
  // A frozen copy of plain data, so neither the caller nor a handler can change the default every guild shares.
  const plain = Array.isArray(def) || (typeof def === "object" && def !== null && Object.getPrototypeOf(def) === Object.prototype);
  const field: Field<T> = { kind, default: plain ? deepFreeze(structuredClone(def)) : def, parse };
  return Object.freeze(field);
}

export interface NumberRules {
  readonly min?: number;
  readonly max?: number;
  readonly integer?: boolean;
}

export interface StringRules {
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: RegExp;
}

export interface RecordRules {
  readonly maxEntries?: number;
  /** Keys must match this, e.g. a snowflake. Keys starting with "$" or containing "." are always rejected. */
  readonly keyPattern?: RegExp;
}

function boolean(def: boolean): Field<boolean> {
  return make("boolean", def, (v) => (typeof v === "boolean" ? ok(v) : fail("expected true or false")));
}

function number(def: number, rules: NumberRules = {}): Field<number> {
  checkLimits("number", rules.min, rules.max);
  return make("number", def, (v) => {
    if (typeof v !== "number" || !Number.isFinite(v)) return fail("expected a number");
    if (rules.integer && !Number.isInteger(v)) return fail("expected a whole number");
    if (rules.min !== undefined && v < rules.min) return fail(`must be at least ${rules.min}`);
    if (rules.max !== undefined && v > rules.max) return fail(`must be at most ${rules.max}`);
    return ok(v);
  });
}

function string(def: string, rules: StringRules = {}): Field<string> {
  checkLimits("string", rules.minLength, rules.maxLength);
  const pattern = stateless(rules.pattern);
  return make("string", def, (v) => {
    if (typeof v !== "string") return fail("expected text");
    if (rules.minLength !== undefined && v.length < rules.minLength) return fail(`must be at least ${rules.minLength} characters`);
    if (rules.maxLength !== undefined && v.length > rules.maxLength) return fail(`must be at most ${rules.maxLength} characters`);
    if (pattern && !pattern.test(v)) return fail("has the wrong format");
    return ok(v);
  });
}

function choice<const C extends readonly [string, ...string[]]>(choices: C, def: C[number]): Field<C[number]> {
  return make("choice", def, (v) =>
    typeof v === "string" && (choices as readonly string[]).includes(v) ? ok(v as C[number]) : fail(`must be one of: ${choices.join(", ")}`),
  );
}

/** A Discord ID (channel, role, user), or null when unset. */
function snowflake(def: string | null = null): Field<string | null> {
  return make("snowflake", def, (v) => {
    if (v === null) return ok(null);
    return typeof v === "string" && SNOWFLAKE.test(v) ? ok(v) : fail("expected a Discord ID or null");
  });
}

function list<T>(item: Field<T>, def: readonly T[] = [], rules: { readonly max?: number } = {}): Field<readonly T[]> {
  return make("list", def, (v) => {
    if (!Array.isArray(v)) return fail("expected a list");
    if (rules.max !== undefined && v.length > rules.max) return fail(`may hold at most ${rules.max} entries`);
    const out: T[] = [];
    for (const [index, entry] of v.entries()) {
      const parsed = item.parse(entry);
      if (!parsed.ok) return fail(`entry ${index + 1} ${parsed.error}`);
      out.push(parsed.value);
    }
    return ok(Object.freeze(out));
  });
}

/** `inner`, or null when unset: an optional channel name, an optional limit. Defaults to null. */
function nullable<T>(inner: Field<T>, def: T | null = null): Field<T | null> {
  return make(`nullable ${inner.kind}`, def, (v) => (v === null ? ok(null) : inner.parse(v)));
}

/** True for keys that would be unsafe as Mongo field names. */
export function isUnsafeKey(key: string): boolean {
  return key.length === 0 || key.startsWith("$") || key.includes(".") || key === "__proto__" || key === "constructor" || key === "prototype";
}

function record<T>(value: Field<T>, def: Readonly<Record<string, T>> = {}, rules: RecordRules = {}): Field<Readonly<Record<string, T>>> {
  const keyPattern = stateless(rules.keyPattern);
  return make("record", def, (v) => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return fail("expected an object");
    const entries = Object.entries(v as Record<string, unknown>);
    if (rules.maxEntries !== undefined && entries.length > rules.maxEntries) return fail(`may hold at most ${rules.maxEntries} entries`);
    const out: Record<string, T> = Object.create(null) as Record<string, T>;
    for (const [key, entry] of entries) {
      if (isUnsafeKey(key)) return fail(`key "${key}" is not allowed`);
      if (keyPattern && !keyPattern.test(key)) return fail(`key "${key}" has the wrong format`);
      const parsed = value.parse(entry);
      if (!parsed.ok) return fail(`"${key}" ${parsed.error}`);
      out[key] = parsed.value;
    }
    return ok(Object.freeze(out));
  });
}

/**
 * A field with your own check: `check` returns an error message for a bad
 * value, or nothing when the value is fine (it is then used as is).
 *
 * ```ts
 * const hexColor = field.custom("#5865f2", (v) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? null : "expected a colour like #5865f2"));
 * ```
 */
function custom<T>(def: T, check: (value: unknown) => string | null | undefined | void, kind = "custom"): Field<T> {
  if (typeof check !== "function") throw new TypeError("field.custom needs a check function");
  return make(kind, def, (v) => {
    let error: unknown;
    try {
      error = check(v);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    return typeof error === "string" && error ? fail(error) : ok(v as T);
  });
}

/** An integer field: `field.integer(5, { min: 1 })` is `field.number(5, { min: 1, integer: true })`. */
function integer(def: number, rules: Omit<NumberRules, "integer"> = {}): Field<number> {
  return number(def, { ...rules, integer: true });
}

/** Field builders: `field.boolean(false)`, `field.number(5, { min: 1, max: 10, integer: true })`, ... */
export const field = { boolean, number, integer, string, choice, snowflake, list, record, nullable, custom } as const;

/** The default config for a schema. */
export function defaultsOf<S extends ConfigSchema>(schema: S): ConfigOf<S> {
  const out: Record<string, unknown> = {};
  for (const [key, f] of Object.entries(schema)) out[key] = f.default;
  return Object.freeze(out) as ConfigOf<S>;
}
