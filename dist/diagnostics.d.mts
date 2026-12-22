import type { PluginRegistry } from "./registry.mjs";
type CommandList = ReturnType<PluginRegistry["allCommands"]>;
export interface LifecycleFailureRecord {
    readonly stage: string;
    readonly plugin: string;
    readonly message: string;
    readonly at: string;
}
export interface FrameworkDiagnostics {
    readonly name: string;
    readonly version: string;
    readonly attached: boolean;
    readonly plugins: readonly string[];
    readonly disabledPlugins: readonly string[];
    readonly commandCount: number;
    /** Text (prefix) commands across all plugins and the app. */
    readonly messageCommandCount: number;
    /** Plugins that are on bot-wide. */
    readonly enabledPlugins: readonly string[];
    readonly componentCount: number;
    /** Guild/plugin entries in the config cache. */
    readonly configCacheSize: number;
    /** Command, component and plugin cooldowns being tracked in memory. */
    readonly activeCooldowns: number;
    readonly recentLifecycleFailures: readonly LifecycleFailureRecord[];
    /** Each plugin's lifecycle status (registered, loaded, failed, unloaded). */
    readonly pluginStatus: Readonly<Record<string, string>>;
}
export declare function buildDiagnostics(input: {
    attached: boolean;
    registry: PluginRegistry;
    disabled: ReadonlySet<string>;
    recentLifecycleFailures: readonly LifecycleFailureRecord[];
    configCacheSize?: number;
    activeCooldowns?: number;
    pluginStatus?: Readonly<Record<string, string>>;
}): FrameworkDiagnostics;
/** Group all registered plugin commands by `command.meta.category` or `plugin.meta.category` (default "general"). */
export declare function groupCommandsByCategory(registry: PluginRegistry): Record<string, CommandList>;
export declare function recordLifecycleFailure(list: LifecycleFailureRecord[], stage: string, error: unknown): void;
export {};
