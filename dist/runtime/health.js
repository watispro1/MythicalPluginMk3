"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildHealth = buildHealth;
exports.formatHealth = formatHealth;
function buildHealth(host) {
    const plugins = host.registry.plugins.map((p) => {
        const scope = host.scopes.get(p.name);
        return {
            name: p.name,
            version: p.definition.version ?? null,
            status: host.statusOf(p.name),
            enabled: !host.disabled.has(p.name),
            listeners: host.scopes.listenerCount(p.name),
            timers: scope.timers.size,
            cleanups: scope.cleanups.length,
            running: scope.inFlight.size,
            errors: scope.errors,
            lastError: scope.lastError,
        };
    });
    const failures = [...host.lifecycleFailures];
    const problems = plugins
        .filter((p) => p.status === "failed")
        .map((p) => {
        const last = failures.filter((f) => f.plugin === p.name).pop();
        return `Plugin ${p.name} failed to load${last ? ` (${last.stage}): ${last.message}` : ""}`;
    });
    return { ok: problems.length === 0, attached: host.attached, ready: host.readyClient !== null, plugins, problems, recentLifecycleFailures: failures };
}
/** Health as a few lines of plain text, e.g. for an owner-only /status command. */
function formatHealth(health) {
    const head = `${health.ok ? "OK" : "PROBLEMS"} · ${health.plugins.length} plugin(s) · ${health.attached ? "attached" : "not attached"} · ${health.ready ? "ready" : "not ready"}`;
    const rows = health.plugins.map((p) => {
        const bits = [p.status, p.enabled ? null : "off", `${p.listeners} listener(s)`, p.running ? `${p.running} running` : null, p.errors ? `${p.errors} error(s)` : null].filter(Boolean);
        return `- ${p.name}${p.version ? `@${p.version}` : ""}: ${bits.join(", ")}`;
    });
    return [head, ...rows, ...health.problems.map((p) => `! ${p}`)].join("\n");
}
