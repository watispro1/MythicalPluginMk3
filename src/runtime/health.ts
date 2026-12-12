/** Per-plugin health: what /status pages and readiness probes show. */
import type { LifecycleFailureRecord } from "../diagnostics";
import type { PluginErrorRecord } from "./scope";
import type { PluginHost, PluginStatus } from "./host";

export interface PluginHealth {
  readonly name: string;
  /** The plugin's declared version, or null. */
  readonly version: string | null;
  readonly status: PluginStatus;
  /** On bot-wide (disablePlugin() turns it off). */
  readonly enabled: boolean;
  /** Its listeners on the client: `events` handlers plus ctx.on listeners. */
  readonly listeners: number;
  /** Scoped timers and cleanups waiting to run. */
  readonly timers: number;
  readonly cleanups: number;
  /** Handlers (events, listeners, timers) running now. */
  readonly running: number;
  /** Handler failures since the framework started. */
  readonly errors: number;
  readonly lastError: PluginErrorRecord | null;
}

export interface FrameworkHealth {
  /** False when a plugin failed to load. A plugin turned off on purpose doesn't count. */
  readonly ok: boolean;
  readonly attached: boolean;
  /** ready() ran and unload() hasn't since. */
  readonly ready: boolean;
  readonly plugins: readonly PluginHealth[];
  /** One sentence per problem, for logs and status pages. Empty when ok. */
  readonly problems: readonly string[];
  readonly recentLifecycleFailures: readonly LifecycleFailureRecord[];
}

export function buildHealth(host: PluginHost): FrameworkHealth {
  const plugins = host.registry.plugins.map((p): PluginHealth => {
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
export function formatHealth(health: FrameworkHealth): string {
  const head = `${health.ok ? "OK" : "PROBLEMS"} · ${health.plugins.length} plugin(s) · ${health.attached ? "attached" : "not attached"} · ${health.ready ? "ready" : "not ready"}`;
  const rows = health.plugins.map((p) => {
    const bits = [p.status, p.enabled ? null : "off", `${p.listeners} listener(s)`, p.running ? `${p.running} running` : null, p.errors ? `${p.errors} error(s)` : null].filter(Boolean);
    return `- ${p.name}${p.version ? `@${p.version}` : ""}: ${bits.join(", ")}`;
  });
  return [head, ...rows, ...health.problems.map((p) => `! ${p}`)].join("\n");
}
