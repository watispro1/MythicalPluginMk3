import type { Client } from "discord.js";
import { type LifecycleFailureRecord } from "../diagnostics.mjs";
import { PluginEventBus } from "../events.mjs";
import { PluginRegistry } from "../registry.mjs";
import { type Plugin } from "../types.mjs";
import { type ContextRuntime } from "./contexts.mjs";
import { Scopes } from "./scope.mjs";
/**
 * registered: not loaded yet. loaded: onLoad succeeded. failed: onLoad threw
 * (or a dependency failed); its listeners are off until a later load works.
 * unloaded: unload() ran.
 */
export type PluginStatus = "registered" | "loaded" | "failed" | "unloaded";
/** What loadPlugin, unloadPlugin and reloadPlugin did. */
export interface HotSwapResult {
    /** The plugins whose lifecycle ran, in the order they were brought back up (or taken down, for unloadPlugin). */
    readonly plugins: readonly string[];
    /** True when commandPayloads() changed, so the host should register commands again. */
    readonly commandsChanged: boolean;
}
export interface HostRuntime extends ContextRuntime {
    readonly options: ContextRuntime["options"] & {
        readonly drainTimeoutMs: number;
        readonly reservedCommands: readonly string[];
    };
    removePluginMetrics?(name: string): void;
}
export declare class PluginHost {
    private readonly rt;
    registry: PluginRegistry;
    readonly disabled: Set<string>;
    readonly scopes: Scopes;
    readonly eventBus: PluginEventBus;
    readonly lifecycleFailures: LifecycleFailureRecord[];
    client: Client | null;
    attached: boolean;
    readyClient: Client | null;
    private loadCalled;
    private readonly status;
    private readonly services;
    private queue;
    private readonly inside;
    constructor(rt: HostRuntime, plugins: readonly unknown[], disabled: readonly string[], report: (plugin: Plugin, error: unknown, where: string) => void);
    statusOf(name: string): PluginStatus;
    /** Service exposed by `name` via provides(), or undefined when not loaded, disabled or unset. */
    serviceOf(name: string): unknown;
    /** Whether a plugin's listeners belong on the client now. */
    isActive(name: string): boolean;
    /** Whether a plugin's inter-plugin event subscriptions should receive events. */
    canReceiveEvents(name: string): boolean;
    /** Runs lifecycle operations one at a time; an operation started from inside one runs at once. */
    exclusive<T>(fn: () => Promise<T>): Promise<T>;
    attachAll(client: Client): void;
    attachOne(plugin: Plugin): void;
    detachOne(name: string): void;
    load(): Promise<void>;
    ready(client: Client): Promise<void>;
    unload(): Promise<void>;
    disable(plugin: Plugin): Promise<boolean>;
    enable(plugin: Plugin): Promise<boolean>;
    /** Adds a plugin while the bot runs: it loads (and gets ready) if the framework already did, and its listeners go on. */
    add(plugin: unknown): Promise<HotSwapResult>;
    /** Removes a plugin while the bot runs: listeners off, handlers drained, onUnload, scoped resources released. */
    remove(plugin: Plugin): Promise<HotSwapResult>;
    /**
     * Replaces a plugin (or restarts it, without a replacement) while the bot
     * runs. Plugins that depend on it are taken down first and brought back up
     * after it, so they never see it half-loaded. The new definition is checked
     * before anything is torn down: a DefinitionError leaves everything running.
     */
    reload(current: Plugin, replacement?: unknown): Promise<HotSwapResult>;
    /** Waits for running handlers of the plugins (all when omitted), up to drainTimeoutMs. */
    drain(names?: readonly string[]): Promise<void>;
    private payloadHash;
    /** onLoad for the given plugins, dependencies first; records each one's status. */
    private loadStage;
    private readyStage;
    /** onUnload for plugins that are up, dependents first; scoped resources are released even when onUnload throws. */
    private unloadStage;
    /** Listeners off, running handlers drained, then onUnload. Returns the failures instead of throwing. */
    private takeDown;
    /** onLoad (when the framework loaded already), onReady (when it is ready), listeners on. */
    private bringUp;
    private failedNames;
    private fail;
    tracked(stage: string, fn: () => Promise<void>): Promise<void>;
}
