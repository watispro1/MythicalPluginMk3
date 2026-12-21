/** Helpers shared by the database-backed config stores. Not exported publicly. */
import type { StoredConfig } from "./types.mjs";
/** Rejects values that are not a plain object or cannot round-trip through JSON. */
export declare function encodeStoredValues(values: StoredConfig): string;
/** A stored config as a private copy, or null when the raw value is missing or not an object. */
export declare function decodeStoredValues(raw: unknown): StoredConfig | null;
/** Table names go into SQL text, so only plain identifiers are allowed. */
export declare function assertIdentifier(name: unknown, what: string): string;
