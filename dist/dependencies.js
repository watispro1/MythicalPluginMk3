"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseDependency = parseDependency;
exports.dependencySpecs = dependencySpecs;
exports.dependenciesOf = dependenciesOf;
exports.checkDependencySpecs = checkDependencySpecs;
exports.orderPlugins = orderPlugins;
exports.withDependents = withDependents;
const semver_1 = require("./semver");
/** "economy@^1.2" -> { name: "economy", range: "^1.2" }. The name is everything before the first "@". */
function parseDependency(entry) {
    const at = entry.indexOf("@");
    if (at === -1)
        return { name: entry, range: null };
    const range = entry.slice(at + 1).trim();
    return { name: entry.slice(0, at), range: range || null };
}
function dependencySpecs(plugin) {
    return (plugin.definition.dependsOn ?? []).map(parseDependency);
}
/** The names of the plugins `plugin` depends on, without version ranges. */
function dependenciesOf(plugin) {
    return dependencySpecs(plugin).map((d) => d.name);
}
/** Problems with one plugin's dependsOn entries on their own (names, ranges, duplicates). */
function checkDependencySpecs(plugin, namePattern) {
    const issues = [];
    const path = `plugin ${String(plugin.definition.name)} > dependsOn`;
    const deps = plugin.definition.dependsOn;
    if (deps === undefined)
        return issues;
    if (!Array.isArray(deps) || deps.some((d) => typeof d !== "string"))
        return [{ path, message: "must be a list of plugin names" }];
    const seen = new Set();
    for (const entry of deps) {
        const { name, range } = parseDependency(entry);
        if (!namePattern.test(name))
            issues.push({ path, message: `must be a list of plugin names, each optionally followed by @range ("${entry}" isn't one)` });
        else if (name === plugin.definition.name)
            issues.push({ path, message: "a plugin can't depend on itself" });
        else if (seen.has(name))
            issues.push({ path, message: `lists plugin ${name} twice` });
        seen.add(name);
        if (entry.includes("@") && (range === null || !(0, semver_1.isValidRange)(range)))
            issues.push({ path, message: `"${entry}" has a version range that isn't valid semver` });
    }
    return issues;
}
/** Version problems between plugins: a range the dependency's declared version doesn't satisfy. */
function versionIssues(plugin, byName) {
    const issues = [];
    for (const { name, range } of dependencySpecs(plugin)) {
        const target = byName.get(name);
        if (!target || range === null || !(0, semver_1.isValidRange)(range))
            continue;
        const version = target.definition.version;
        const where = `plugin ${plugin.name} > dependsOn`;
        if (version === undefined || (0, semver_1.parseVersion)(version) === null)
            issues.push({ path: where, message: `needs plugin ${name}@${range}, but ${name} declares no version` });
        else if (!(0, semver_1.satisfies)(version, range))
            issues.push({ path: where, message: `needs plugin ${name}@${range}, but ${name} is ${version}` });
    }
    return issues;
}
/**
 * Plugins sorted so dependencies come first. Unknown dependencies, version
 * mismatches and cycles are reported as issues; when there are any, `ordered`
 * is the input order.
 */
function orderPlugins(plugins) {
    const byName = new Map();
    for (const plugin of plugins)
        if (!byName.has(plugin.name))
            byName.set(plugin.name, plugin);
    const issues = [];
    for (const plugin of plugins) {
        for (const dep of dependenciesOf(plugin)) {
            if (!byName.has(dep))
                issues.push({ path: `plugin ${plugin.name} > dependsOn`, message: `needs plugin "${dep}", which is not in the plugin list` });
        }
        issues.push(...versionIssues(plugin, byName));
    }
    if (issues.length)
        return { ordered: plugins, issues };
    const ordered = [];
    const done = new Set();
    const reported = new Set();
    const stack = [];
    const visit = (plugin) => {
        if (done.has(plugin.name))
            return;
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
            if (target)
                visit(target);
        }
        stack.pop();
        if (!done.has(plugin.name)) {
            done.add(plugin.name);
            ordered.push(plugin);
        }
    };
    for (const plugin of plugins)
        visit(plugin);
    return issues.length ? { ordered: plugins, issues } : { ordered, issues };
}
/** `name` and every plugin that depends on it, directly or not, in `plugins` order (dependencies first). */
function withDependents(plugins, name) {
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
