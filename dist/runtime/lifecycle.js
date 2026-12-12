"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runStage = runStage;
exports.changedKeys = changedKeys;
exports.sameValue = sameValue;
const errors_1 = require("../errors");
const dependencies_1 = require("../dependencies");
/**
 * Run one hook for every plugin in the given order. One plugin failing never
 * stops the others (apart from the plugins that depend on it, when asked);
 * every failure is collected into a single LifecycleError.
 */
async function runStage(plugins, stage, run, options) {
    const failures = [];
    const failed = new Set(options.alreadyFailed ?? []);
    for (const plugin of plugins) {
        const brokenDep = options.skipDependents ? (0, dependencies_1.dependenciesOf)(plugin).find((dep) => failed.has(dep)) : undefined;
        if (brokenDep) {
            failed.add(plugin.name);
            failures.push({ plugin: plugin.name, error: new errors_1.FrameworkError("dependency_failed", `skipped because plugin ${brokenDep} failed ${stage}`) });
            continue;
        }
        try {
            await run(plugin);
        }
        catch (error) {
            failed.add(plugin.name);
            failures.push({ plugin: plugin.name, error });
        }
    }
    if (failures.length)
        throw new errors_1.LifecycleError(stage, failures);
}
/** The keys whose values differ, compared as JSON (config values are plain data). */
function changedKeys(previous, next) {
    return Object.keys(next).filter((key) => !sameValue(previous[key], next[key]));
}
/**
 * Deep equality for config values (plain data). Unlike comparing JSON text,
 * the order of an object's keys doesn't matter, so a record saved with its
 * keys in another order isn't reported as changed.
 */
function sameValue(a, b) {
    if (Object.is(a, b))
        return true;
    if (typeof a !== "object" || typeof b !== "object" || a === null || b === null)
        return false;
    if (Array.isArray(a) !== Array.isArray(b))
        return false;
    if (Array.isArray(a) && Array.isArray(b))
        return a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && sameValue(a[k], b[k]));
}
