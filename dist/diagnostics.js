"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildDiagnostics = buildDiagnostics;
exports.groupCommandsByCategory = groupCommandsByCategory;
exports.recordLifecycleFailure = recordLifecycleFailure;
const meta_1 = require("./meta");
const errors_1 = require("./errors");
function buildDiagnostics(input) {
    return {
        name: meta_1.FRAMEWORK_NAME,
        version: meta_1.FRAMEWORK_VERSION,
        attached: input.attached,
        plugins: input.registry.plugins.map((p) => p.name),
        disabledPlugins: [...input.disabled],
        commandCount: input.registry.allCommands().length,
        messageCommandCount: input.registry.allMessageCommands().length,
        enabledPlugins: input.registry.plugins.filter((p) => !input.disabled.has(p.name)).map((p) => p.name),
        componentCount: input.registry.allComponents().length,
        configCacheSize: input.configCacheSize ?? 0,
        activeCooldowns: input.activeCooldowns ?? 0,
        recentLifecycleFailures: [...input.recentLifecycleFailures],
        pluginStatus: { ...(input.pluginStatus ?? Object.fromEntries(input.registry.plugins.map((p) => [p.name, "registered"]))) },
    };
}
/** Group all registered plugin commands by `command.meta.category` or `plugin.meta.category` (default "general"). */
function groupCommandsByCategory(registry) {
    const groups = {};
    for (const entry of registry.allCommands()) {
        const raw = entry.command.meta?.category ?? entry.plugin.definition.meta?.category;
        const cat = typeof raw === "string" && raw.trim() ? raw.trim() : "general";
        (groups[cat] ??= []).push(entry);
    }
    return groups;
}
function recordLifecycleFailure(list, stage, error) {
    if (!(error instanceof errors_1.LifecycleError))
        return;
    const at = new Date().toISOString();
    for (const f of error.failures) {
        list.push({ stage, plugin: f.plugin, message: f.error instanceof Error ? f.error.message : String(f.error), at });
    }
    if (list.length > 20)
        list.splice(0, list.length - 20);
}
