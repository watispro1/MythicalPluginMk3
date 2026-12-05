import { FrameworkError, LifecycleError } from "../errors";
import { dependenciesOf } from "../dependencies";
import type { Plugin } from "../types";

export interface StageOptions {
  /** Skip a plugin whose dependency failed earlier in the same stage, and report it as failed too. */
  readonly skipDependents: boolean;
}

/**
 * Run one hook for every plugin in the given order. One plugin failing never
 * stops the others (apart from the plugins that depend on it, when asked);
 * every failure is collected into a single LifecycleError.
 */
export async function runStage(plugins: readonly Plugin[], stage: string, run: (plugin: Plugin) => unknown, options: StageOptions): Promise<void> {
  const failures: Array<{ plugin: string; error: unknown }> = [];
  const failed = new Set<string>();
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
  return Object.keys(next).filter((key) => JSON.stringify(previous[key]) !== JSON.stringify(next[key]));
}
