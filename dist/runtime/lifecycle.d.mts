import type { Plugin } from "../types.mjs";
export interface StageOptions {
    /** Skip a plugin whose dependency failed earlier in the same stage, and report it as failed too. */
    readonly skipDependents: boolean;
    /** Plugins that failed before this stage; with skipDependents, the plugins needing them are skipped too. */
    readonly alreadyFailed?: ReadonlySet<string>;
}
/**
 * Run one hook for every plugin in the given order. One plugin failing never
 * stops the others (apart from the plugins that depend on it, when asked);
 * every failure is collected into a single LifecycleError.
 */
export declare function runStage(plugins: readonly Plugin[], stage: string, run: (plugin: Plugin) => unknown, options: StageOptions): Promise<void>;
/** The keys whose values differ, compared as JSON (config values are plain data). */
export declare function changedKeys(previous: Readonly<Record<string, unknown>>, next: Readonly<Record<string, unknown>>): string[];
/**
 * Deep equality for config values (plain data). Unlike comparing JSON text,
 * the order of an object's keys doesn't matter, so a record saved with its
 * keys in another order isn't reported as changed.
 */
export declare function sameValue(a: unknown, b: unknown): boolean;
