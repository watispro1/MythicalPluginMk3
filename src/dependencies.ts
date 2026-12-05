/**
 * Ordering plugins by `dependsOn`. A plugin always comes after the plugins it
 * depends on; otherwise the order they were listed in is kept, so a bot with
 * no dependencies sees no change.
 */
import type { Issue } from "./errors";
import type { Plugin } from "./types";

export interface PluginOrder {
  readonly ordered: readonly Plugin[];
  readonly issues: readonly Issue[];
}

export function dependenciesOf(plugin: Plugin): readonly string[] {
  return plugin.definition.dependsOn ?? [];
}

/**
 * Plugins sorted so dependencies come first. Unknown dependencies and cycles
 * are reported as issues; when there are any, `ordered` is the input order.
 */
export function orderPlugins(plugins: readonly Plugin[]): PluginOrder {
  const byName = new Map<string, Plugin>();
  for (const plugin of plugins) if (!byName.has(plugin.name)) byName.set(plugin.name, plugin);

  const issues: Issue[] = [];
  for (const plugin of plugins) {
    for (const dep of dependenciesOf(plugin)) {
      if (!byName.has(dep)) issues.push({ path: `plugin ${plugin.name} > dependsOn`, message: `needs plugin "${dep}", which is not in the plugin list` });
    }
  }
  if (issues.length) return { ordered: plugins, issues };

  const ordered: Plugin[] = [];
  const done = new Set<string>();
  const reported = new Set<string>();
  const stack: string[] = [];

  const visit = (plugin: Plugin): void => {
    if (done.has(plugin.name)) return;
    const at = stack.indexOf(plugin.name);
    if (at !== -1) {
      const cycle = [...stack.slice(at), plugin.name];
      const key = cycle.slice(0, -1).sort().join(",");
      if (!reported.has(key)) {
        reported.add(key);
        issues.push({ path: `plugin ${plugin.name} > dependsOn`, message: `dependency cycle: ${cycle.join(" -> ")}` });
      }
      return;
    }
    stack.push(plugin.name);
    for (const dep of dependenciesOf(plugin)) {
      const target = byName.get(dep);
      if (target) visit(target);
    }
    stack.pop();
    if (!done.has(plugin.name)) {
      done.add(plugin.name);
      ordered.push(plugin);
    }
  };
  for (const plugin of plugins) visit(plugin);

  return issues.length ? { ordered: plugins, issues } : { ordered, issues };
}
