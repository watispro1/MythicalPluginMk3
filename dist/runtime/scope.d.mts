/**
 * What each plugin holds at runtime besides its definition: its client
 * listeners (from `events` and from ctx.on), its timers and cleanups, the
 * handlers still running, and its error count. Everything a plugin registers
 * through its context is released when the plugin unloads, so a reload or an
 * unload never leaves a listener or a timer behind.
 */
import type { Client, ClientEvents } from "discord.js";
import type { EventContext, Plugin } from "../types.mjs";
type Handler = (...args: unknown[]) => unknown;
interface ScopedListener {
    readonly event: keyof ClientEvents;
    readonly handler: Handler;
}
export interface PluginErrorRecord {
    readonly where: string;
    readonly message: string;
    readonly at: string;
}
/** The state of one plugin's resources. */
export declare class PluginScope {
    readonly listeners: Set<ScopedListener>;
    readonly cleanups: Array<() => unknown>;
    readonly timers: Set<NodeJS.Timeout>;
    readonly inFlight: Set<Promise<unknown>>;
    errors: number;
    lastError: PluginErrorRecord | null;
}
export interface ScopeHost {
    /** Log and report a failure of one of the plugin's handlers. */
    report(plugin: Plugin, error: unknown, where: string): void;
}
export declare class Scopes {
    private readonly host;
    private readonly scopes;
    private bound;
    /** Plugins whose listeners are on a client, and which client. */
    private readonly clients;
    constructor(host: ScopeHost);
    get(name: string): PluginScope;
    /** Runs a handler of the plugin, tracked until it settles; failures go to report(). */
    run(plugin: Plugin, where: string, fn: () => unknown): Promise<void>;
    /** Tracks an externally awaited promise (commands, context menus, components, autocomplete) in a plugin's inFlight set. */
    track<T>(pluginName: string, promise: Promise<T>): Promise<T>;
    /** Waits until the plugins (all when omitted) have no handler running, or `timeoutMs` passed. True when idle. */
    idle(names?: readonly string[], timeoutMs?: number): Promise<boolean>;
    /** Binds the router (plugin null) or any other listener that isn't a plugin handler. */
    bindRaw(client: Client, event: keyof ClientEvents, fn: (...args: unknown[]) => void): void;
    /** Puts a plugin's `events` handlers and its ctx.on listeners on the client. */
    attach(plugin: Plugin, client: Client, ctx: () => EventContext): void;
    /** Takes listeners off the client they were added to (not whatever client is current). */
    detach(which: (plugin: string | null) => boolean): void;
    /** Whether the plugin's listeners are on a client now. */
    isAttached(name: string): boolean;
    listenerCount(name: string): number;
    /** ctx.on(): remembered in the scope, and bound now when the plugin is active. */
    addListener(plugin: Plugin, event: keyof ClientEvents, handler: Handler): () => void;
    addCleanup(plugin: Plugin, fn: () => unknown): () => void;
    addTimer(plugin: Plugin, fn: () => unknown, ms: number, repeat: boolean): () => void;
    /**
     * Releases what the plugin registered through its context: timers cleared,
     * scoped listeners removed, cleanups run (last first). Cleanup errors are
     * reported, and every cleanup runs.
     */
    dispose(plugin: Plugin): Promise<void>;
    /** Forgets a plugin removed from the framework. */
    forget(name: string): void;
    private bindScoped;
}
export {};
