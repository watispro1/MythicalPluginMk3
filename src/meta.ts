import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The package's name and version, read from package.json so they are written
 * down in exactly one place. This file sits one level below the package root
 * both in src/ and in dist/, so the same relative path works for both.
 */
const pkg = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8")) as { name: string; version: string };

export const FRAMEWORK_NAME: string = pkg.name;
export const FRAMEWORK_VERSION: string = pkg.version;
