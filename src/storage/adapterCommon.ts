/** Helpers shared by the database-backed config stores. Not exported publicly. */
import type { StoredConfig } from "./types";

/** Rejects values that are not a plain object or cannot round-trip through JSON. */
export function encodeStoredValues(values: StoredConfig): string {
  if (!values || typeof values !== "object" || Array.isArray(values)) {
    throw new TypeError("Stored config must be a plain object");
  }
  let text: string | undefined;
  try {
    text = JSON.stringify(values);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new TypeError(`Stored config must be JSON-serializable: ${message}`, { cause: error });
  }
  if (text === undefined) throw new TypeError("Stored config must be JSON-serializable");
  return text;
}

/** A stored config as a private copy, or null when the raw value is missing or not an object. */
export function decodeStoredValues(raw: unknown): StoredConfig | null {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return structuredClone(value) as StoredConfig;
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Table names go into SQL text, so only plain identifiers are allowed. */
export function assertIdentifier(name: unknown, what: string): string {
  if (typeof name !== "string" || !IDENTIFIER.test(name)) {
    throw new TypeError(`${what} must be a plain SQL identifier (letters, digits and _): ${String(name)}`);
  }
  return name;
}
