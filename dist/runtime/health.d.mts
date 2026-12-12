/** Per-plugin health: what /status pages and readiness probes show. */
import type { LifecycleFailureRecord } from "../diagnostics.mjs";
import type { PluginErrorRecord } from "./scope.mjs";
import type { PluginHost, PluginStatus } from "./host.mjs";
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
export declare function buildHealth(host: PluginHost): FrameworkHealth;
/** Health as a few lines of plain text, e.g. for an owner-only /status command. */
export declare function formatHealth(health: FrameworkHealth): string;
