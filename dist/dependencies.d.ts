/**
 * Ordering plugins by `dependsOn`. A plugin always comes after the plugins it
 * depends on; otherwise the order they were listed in is kept, so a bot with
 * no dependencies sees no change.
 */
import type { Issue } from "./errors";
import type { Plugin } from "./types";
export interface PluginOrder {
    readonly ordered: readonly Plugin[];
    readonly issues: readonly Issue[];
}
export declare function dependenciesOf(plugin: Plugin): readonly string[];
/**
 * Plugins sorted so dependencies come first. Unknown dependencies and cycles
 * are reported as issues; when there are any, `ordered` is the input order.
 */
export declare function orderPlugins(plugins: readonly Plugin[]): PluginOrder;
