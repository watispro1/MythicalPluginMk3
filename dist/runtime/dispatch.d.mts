/**
 * Dispatch for slash commands, text (prefix) commands, context menus, components
 * and autocomplete, plus the middleware chain that wraps handlers after gates pass.
 */
import { type AutocompleteInteraction, type ChatInputCommandInteraction, type ContextMenuCommandInteraction, type Message } from "discord.js";
import { type PluginRegistry } from "../registry.mjs";
import type { ComponentInteraction, Plugin } from "../types.mjs";
import { type ContextRuntime } from "./contexts.mjs";
import { type GateRuntime } from "./gates.mjs";
import type { MetricsTracker } from "./metrics.mjs";
export interface DispatchRuntime extends GateRuntime, ContextRuntime {
    readonly registry: PluginRegistry;
    readonly metrics: MetricsTracker;
    ownsCustomId(customId: string): boolean;
    reportError(plugin: Plugin, error: unknown, where: string): void;
}
export declare function dispatchCommand(rt: DispatchRuntime, interaction: ChatInputCommandInteraction): Promise<boolean>;
/** Run a text (prefix) command on a message. Returns false when it is not one of this framework's commands. */
export declare function dispatchMessage(rt: DispatchRuntime, message: Message): Promise<boolean>;
/** dispatchMessage with the framework's own error reply. Non-commands are ignored before anything is read from them. */
export declare function handleMessage(rt: DispatchRuntime, message: Message): Promise<boolean>;
export declare function dispatchContextMenu(rt: DispatchRuntime, interaction: ContextMenuCommandInteraction): Promise<boolean>;
export declare function dispatchComponent(rt: DispatchRuntime, interaction: ComponentInteraction): Promise<boolean>;
export declare function dispatchAutocomplete(rt: DispatchRuntime, interaction: AutocompleteInteraction): Promise<boolean>;
