/**
 * Ordering plugins by `dependsOn`. A plugin always comes after the plugins it
 * depends on; otherwise the order they were listed in is kept, so a bot with
 * no dependencies sees no change.
 *
 * A dependency is a plugin name, optionally with a semver range after "@":
 * `"economy"`, `"economy@^1.2.0"`. A range needs the dependency to declare a
 * `version` that satisfies it.
 */
import type { Issue } from "./errors";
import type { Plugin } from "./types";
import { isValidRange, parseVersion, satisfies } from "./semver";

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
export function parseDependency(entry: string): DependencySpec {
  const at = entry.indexOf("@");
  if (at === -1) return { name: entry, range: null };
  const range = entry.slice(at + 1).trim();
  return { name: entry.slice(0, at), range: range || null };
}

export function dependencySpecs(plugin: Plugin): readonly DependencySpec[] {
  return (plugin.definition.dependsOn ?? []).map(parseDependency);
}

/** The names of the plugins `plugin` depends on, without version ranges. */
export function dependenciesOf(plugin: Plugin): readonly string[] {
  return dependencySpecs(plugin).map((d) => d.name);
}

/** Problems with one plugin's dependsOn entries on their own (names, ranges, duplicates). */
export function checkDependencySpecs(plugin: Plugin, namePattern: RegExp): Issue[] {
  const issues: Issue[] = [];
  const path = `plugin ${String(plugin.definition.name)} > dependsOn`;
  const deps: unknown = plugin.definition.dependsOn;
  if (deps === undefined) return issues;
  if (!Array.isArray(deps) || deps.some((d) => typeof d !== "string")) return [{ path, message: "must be a list of plugin names" }];
  const seen = new Set<string>();
  for (const entry of deps as string[]) {
    const { name, range } = parseDependency(entry);
    if (!namePattern.test(name)) issues.push({ path, message: `must be a list of plugin names, each optionally followed by @range ("${entry}" isn't one)` });
    else if (name === plugin.definition.name) issues.push({ path, message: "a plugin can't depend on itself" });
    else if (seen.has(name)) issues.push({ path, message: `lists plugin ${name} twice` });
    seen.add(name);
    if (entry.includes("@") && (range === null || !isValidRange(range))) issues.push({ path, message: `"${entry}" has a version range that isn't valid semver` });
  }
  return issues;
}

/** Version problems between plugins: a range the dependency's declared version doesn't satisfy. */
function versionIssues(plugin: Plugin, byName: ReadonlyMap<string, Plugin>): Issue[] {
  const issues: Issue[] = [];
  for (const { name, range } of dependencySpecs(plugin)) {
    const target = byName.get(name);
    if (!target || range === null || !isValidRange(range)) continue;
    const version = target.definition.version;
    const where = `plugin ${plugin.name} > dependsOn`;
    if (version === undefined || parseVersion(version) === null) issues.push({ path: where, message: `needs plugin ${name}@${range}, but ${name} declares no version` });
    else if (!satisfies(version, range)) issues.push({ path: where, message: `needs plugin ${name}@${range}, but ${name} is ${version}` });
  }
  return issues;
}

/**
 * Plugins sorted so dependencies come first. Unknown dependencies, version
 * mismatches and cycles are reported as issues; when there are any, `ordered`
 * is the input order.
 */
export function orderPlugins(plugins: readonly Plugin[]): PluginOrder {
  const byName = new Map<string, Plugin>();
  for (const plugin of plugins) if (!byName.has(plugin.name)) byName.set(plugin.name, plugin);

  const issues: Issue[] = [];
  for (const plugin of plugins) {
    for (const dep of dependenciesOf(plugin)) {
      if (!byName.has(dep)) issues.push({ path: `plugin ${plugin.name} > dependsOn`, message: `needs plugin "${dep}", which is not in the plugin list` });
    }
    issues.push(...versionIssues(plugin, byName));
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

/** `name` and every plugin that depends on it, directly or not, in `plugins` order (dependencies first). */
export function withDependents(plugins: readonly Plugin[], name: string): Plugin[] {
  const affected = new Set([name]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of plugins) {
      if (!affected.has(p.name) && dependenciesOf(p).some((d) => affected.has(d))) {
        affected.add(p.name);
        grew = true;
      }
    }
  }
  return plugins.filter((p) => affected.has(p.name));
}
