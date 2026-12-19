import type { CommandDefinition, ComponentDefinition, ContextMenuDefinition, ContextMenuKind, Plugin, SubcommandDefinition, SubcommandGroupDefinition } from "./types.mjs";
export interface CommandEntry {
    readonly plugin: Plugin;
    readonly command: CommandDefinition;
}
export interface ContextMenuEntry {
    readonly plugin: Plugin;
    readonly contextMenu: ContextMenuDefinition;
}
export interface ComponentEntry {
    readonly plugin: Plugin;
    readonly component: ComponentDefinition;
}
/** What actually runs for an invocation: the command, optional group, and subcommand when there is one. */
export interface ResolvedCommand {
    readonly plugin: Plugin;
    readonly command: CommandDefinition;
    readonly group: SubcommandGroupDefinition | null;
    readonly subcommand: SubcommandDefinition | null;
    /** "ping", "tags add", or "config channel set". */
    readonly path: string;
}
export interface RegistryOptions {
    /** Command names the host bot registers itself; a plugin using one is a definition error. */
    readonly reservedCommands?: readonly string[];
}
/**
 * The checked set of plugins and lookup tables built from them. Construction
 * throws one DefinitionError listing every problem in every plugin.
 */
export declare class PluginRegistry {
    /** Every plugin, dependencies before the plugins that need them, otherwise in the order given. */
    readonly plugins: readonly Plugin[];
    private readonly byName;
    private readonly commands;
    private readonly contextMenus;
    private readonly components;
    constructor(plugins: readonly unknown[], options?: RegistryOptions);
    get(name: string): Plugin | undefined;
    /** The plugins `name` lists in dependsOn. */
    dependencies(name: string): string[];
    /** The plugins that list `name` in dependsOn. */
    dependents(name: string): string[];
    commandNames(): string[];
    hasCommand(name: string): boolean;
    command(name: string): CommandEntry | undefined;
    allCommands(): CommandEntry[];
    /** The command plus optional group and subcommand an interaction names, or null when this registry doesn't own it. */
    resolve(name: string, subcommand: string | null, group?: string | null): ResolvedCommand | null;
    contextMenu(kind: ContextMenuKind, name: string): ContextMenuEntry | undefined;
    allContextMenus(): ContextMenuEntry[];
    component(plugin: string, handler: string): ComponentEntry | undefined;
    allComponents(): ComponentEntry[];
}
/** The subcommand (and optional group) of an entry already looked up, or null when none matches. */
export declare function resolveEntry(entry: CommandEntry, subcommand: string | null, group?: string | null): ResolvedCommand | null;
