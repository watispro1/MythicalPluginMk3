/**
 * JSON Schema export for config schemas. Tools, editors and admin panels can
 * read the field names, types, limits, choices and defaults without importing
 * the framework's TypeScript types.
 */
import type { ConfigSchema, JsonSchema } from "./schema.mjs";
/** The JSON Schema dialect that `configJsonSchema` writes. */
export declare const JSON_SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";
export interface ConfigJsonSchemaOptions {
    readonly title?: string;
    readonly description?: string;
}
export interface ConfigJsonSchema {
    readonly $schema: string;
    readonly title?: string;
    readonly description?: string;
    readonly type: "object";
    readonly properties: Readonly<Record<string, JsonSchema>>;
    readonly additionalProperties: false;
}
/**
 * A JSON Schema (draft 2020-12) object for a config schema. Every property is
 * optional because `resolveConfig` fills defaults; `additionalProperties` is
 * false because unknown stored keys are ignored. Regex flags other than none
 * are not part of JSON Schema, so only the pattern source is written. String
 * `minLength`/`maxLength` count UTF-16 code units at runtime but code points
 * in JSON Schema, so an emoji counts as two at runtime and one in the schema.
 */
export declare function configJsonSchema(schema: ConfigSchema, options?: ConfigJsonSchemaOptions): ConfigJsonSchema;
