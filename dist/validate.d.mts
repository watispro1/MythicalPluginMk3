/**
 * Checks plugin definitions before anything is registered. Every problem is
 * collected and reported at once, so a broken plugin fails loudly at startup
 * instead of being skipped with a warning.
 */
import type { Issue } from "./errors.mjs";
import { type Plugin } from "./types.mjs";
/** Discord's rule for command and option names, restricted to lowercase. */
export declare const COMMAND_NAME: RegExp;
export declare const PLUGIN_NAME: RegExp;
/** Every problem in one plugin's definition. An empty list means it is valid. */
export declare function validatePlugin(plugin: unknown): Issue[];
/**
 * Problems that only show across plugins: one name used by two plugins, one
 * command name in two plugins or in a plugin and the host bot, and missing or
 * circular dependencies. Duplicates name both sources.
 */
export declare function validateRegistry(plugins: readonly Plugin[], reservedCommands?: readonly string[]): Issue[];
