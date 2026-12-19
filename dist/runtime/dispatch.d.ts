/**
 * Interaction dispatch for commands, context menus, components and autocomplete,
 * plus the middleware chain that wraps handlers after gates pass.
 */
import { type AutocompleteInteraction, type ChatInputCommandInteraction, type ContextMenuCommandInteraction } from "discord.js";
import { type PluginRegistry } from "../registry";
import type { ComponentInteraction, Plugin } from "../types";
import { type ContextRuntime } from "./contexts";
import { type GateRuntime } from "./gates";
import type { MetricsTracker } from "./metrics";
export interface DispatchRuntime extends GateRuntime, ContextRuntime {
    readonly registry: PluginRegistry;
    readonly metrics: MetricsTracker;
    ownsCustomId(customId: string): boolean;
    reportError(plugin: Plugin, error: unknown, where: string): void;
}
export declare function dispatchCommand(rt: DispatchRuntime, interaction: ChatInputCommandInteraction): Promise<boolean>;
export declare function dispatchContextMenu(rt: DispatchRuntime, interaction: ContextMenuCommandInteraction): Promise<boolean>;
export declare function dispatchComponent(rt: DispatchRuntime, interaction: ComponentInteraction): Promise<boolean>;
export declare function dispatchAutocomplete(rt: DispatchRuntime, interaction: AutocompleteInteraction): Promise<boolean>;
