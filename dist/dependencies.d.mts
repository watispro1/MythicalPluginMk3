/**
 * Ordering plugins by `dependsOn`. A plugin always comes after the plugins it
 * depends on; otherwise the order they were listed in is kept, so a bot with
 * no dependencies sees no change.
 *
 * A dependency is a plugin name, optionally with a semver range after "@":
 * `"economy"`, `"economy@^1.2.0"`. A range needs the dependency to declare a
 * `version` that satisfies it.
 */
import type { Issue } from "./errors.mjs";
import type { Plugin } from "./types.mjs";
export interface PluginOrder {
    readonly ordered: readonly Plugin[];
    readonly issues: readonly Issue[];
}
/** One entry of dependsOn, split into the plugin name and the version range (null when any version will do). */
export interface DependencySpec {
    readonly name: string;
    readonly range: string | null;
}
/** "economy@^1.2" -> { name: "economy", range: "^1.2" }. The name is everything before the first "@". */
export declare function parseDependency(entry: string): DependencySpec;
export declare function dependencySpecs(plugin: Plugin): readonly DependencySpec[];
/** The names of the plugins `plugin` depends on, without version ranges. */
export declare function dependenciesOf(plugin: Plugin): readonly string[];
/** Problems with one plugin's dependsOn entries on their own (names, ranges, duplicates). */
export declare function checkDependencySpecs(plugin: Plugin, namePattern: RegExp): Issue[];
/**
 * Plugins sorted so dependencies come first. Unknown dependencies, version
 * mismatches and cycles are reported as issues; when there are any, `ordered`
 * is the input order.
 */
export declare function orderPlugins(plugins: readonly Plugin[]): PluginOrder;
/** `name` and every plugin that depends on it, directly or not, in `plugins` order (dependencies first). */
export declare function withDependents(plugins: readonly Plugin[], name: string): Plugin[];
