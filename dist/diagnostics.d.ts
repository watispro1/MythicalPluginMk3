import type { PluginRegistry } from "./registry";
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
    readonly recentLifecycleFailures: readonly LifecycleFailureRecord[];
}
export declare function buildDiagnostics(input: {
    attached: boolean;
    registry: PluginRegistry;
    disabled: ReadonlySet<string>;
    recentLifecycleFailures: readonly LifecycleFailureRecord[];
}): FrameworkDiagnostics;
/** Group all registered plugin commands by `command.meta.category` or `plugin.meta.category` (default "general"). */
export declare function groupCommandsByCategory(registry: PluginRegistry): Record<string, CommandList>;
export declare function recordLifecycleFailure(list: LifecycleFailureRecord[], stage: string, error: unknown): void;
export {};
