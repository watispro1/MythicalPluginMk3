import { FrameworkError, LifecycleError } from "../errors";
import { dependenciesOf } from "../dependencies";
import type { Plugin } from "../types";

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
export async function runStage(plugins: readonly Plugin[], stage: string, run: (plugin: Plugin) => unknown, options: StageOptions): Promise<void> {
  const failures: Array<{ plugin: string; error: unknown }> = [];
  const failed = new Set<string>(options.alreadyFailed ?? []);
  for (const plugin of plugins) {
    const brokenDep = options.skipDependents ? dependenciesOf(plugin).find((dep) => failed.has(dep)) : undefined;
    if (brokenDep) {
      failed.add(plugin.name);
      failures.push({ plugin: plugin.name, error: new FrameworkError("dependency_failed", `skipped because plugin ${brokenDep} failed ${stage}`) });
      continue;
    }
    try {
      await run(plugin);
    } catch (error) {
      failed.add(plugin.name);
      failures.push({ plugin: plugin.name, error });
    }
  }
  if (failures.length) throw new LifecycleError(stage, failures);
}

/** The keys whose values differ, compared as JSON (config values are plain data). */
export function changedKeys(previous: Readonly<Record<string, unknown>>, next: Readonly<Record<string, unknown>>): string[] {
  return Object.keys(next).filter((key) => !sameValue(previous[key], next[key]));
}

/**
 * Deep equality for config values (plain data). Unlike comparing JSON text,
 * the order of an object's keys doesn't matter, so a record saved with its
 * keys in another order isn't reported as changed.
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
