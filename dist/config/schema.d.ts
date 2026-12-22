/**
 * A small typed schema for per-guild plugin config. Each field knows its
 * default and how to check a stored value, so a plugin always sees a complete,
 * valid config object even when the stored document is old, partial or was
 * edited by hand.
 */
export type ParseResult<T> = {
    readonly ok: true;
    readonly value: T;
} | {
    readonly ok: false;
    readonly error: string;
};
/** A JSON Schema draft 2020-12 fragment. */
export type JsonSchema = Readonly<Record<string, unknown>>;
export interface Field<T> {
    readonly kind: string;
    readonly default: T;
    /** JSON Schema constraints for this field, without its default. */
    readonly json: JsonSchema;
    parse(value: unknown): ParseResult<T>;
}
export type ConfigSchema = Readonly<Record<string, Field<unknown>>>;
/** The config object a plugin's handlers receive for a schema. */
export type ConfigOf<S extends ConfigSchema> = {
    readonly [K in keyof S]: S[K] extends Field<infer T> ? T : never;
};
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
declare function boolean(def: boolean): Field<boolean>;
declare function number(def: number, rules?: NumberRules): Field<number>;
declare function string(def: string, rules?: StringRules): Field<string>;
declare function choice<const C extends readonly [string, ...string[]]>(choices: C, def: C[number]): Field<C[number]>;
/** A Discord ID (channel, role, user), or null when unset. */
declare function snowflake(def?: string | null): Field<string | null>;
declare function list<T>(item: Field<T>, def?: readonly T[], rules?: {
    readonly max?: number;
}): Field<readonly T[]>;
/** `inner`, or null when unset: an optional channel name, an optional limit. Defaults to null. */
declare function nullable<T>(inner: Field<T>, def?: T | null): Field<T | null>;
/** True for keys that would be unsafe as Mongo field names. */
export declare function isUnsafeKey(key: string): boolean;
declare function record<T>(value: Field<T>, def?: Readonly<Record<string, T>>, rules?: RecordRules): Field<Readonly<Record<string, T>>>;
/**
 * A field with your own check: `check` returns an error message for a bad
 * value, or nothing when the value is fine (it is then used as is).
 *
 * ```ts
 * const hexColor = field.custom("#5865f2", (v) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? null : "expected a colour like #5865f2"));
 * ```
 */
declare function custom<T>(def: T, check: (value: unknown) => string | null | undefined | void, kind?: string): Field<T>;
/** An integer field: `field.integer(5, { min: 1 })` is `field.number(5, { min: 1, integer: true })`. */
declare function integer(def: number, rules?: Omit<NumberRules, "integer">): Field<number>;
/** Field builders: `field.boolean(false)`, `field.number(5, { min: 1, max: 10, integer: true })`, ... */
export declare const field: {
    readonly boolean: typeof boolean;
    readonly number: typeof number;
    readonly integer: typeof integer;
    readonly string: typeof string;
    readonly choice: typeof choice;
    readonly snowflake: typeof snowflake;
    readonly list: typeof list;
    readonly record: typeof record;
    readonly nullable: typeof nullable;
    readonly custom: typeof custom;
};
/** The default config for a schema. */
export declare function defaultsOf<S extends ConfigSchema>(schema: S): ConfigOf<S>;
export {};
