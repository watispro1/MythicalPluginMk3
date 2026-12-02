import type { CommandDefinition, ComponentDefinition, Plugin, SubcommandDefinition } from "./types";
export interface CommandEntry {
    readonly plugin: Plugin;
    readonly command: CommandDefinition;
}
export interface ComponentEntry {
    readonly plugin: Plugin;
    readonly component: ComponentDefinition;
}
/** What actually runs for an invocation: the command, and the subcommand when there is one. */
export interface ResolvedCommand {
    readonly plugin: Plugin;
    readonly command: CommandDefinition;
    readonly subcommand: SubcommandDefinition | null;
    /** "ping" or "tags add". */
    readonly path: string;
}
/**
 * The checked set of plugins and lookup tables built from them. Construction
 * throws one DefinitionError listing every problem in every plugin.
 */
export declare class PluginRegistry {
    readonly plugins: readonly Plugin[];
    private readonly commands;
    private readonly components;
    constructor(plugins: readonly unknown[]);
    get(name: string): Plugin | undefined;
    commandNames(): string[];
    hasCommand(name: string): boolean;
    command(name: string): CommandEntry | undefined;
    allCommands(): CommandEntry[];
    /** The command plus subcommand an interaction names, or null when this registry doesn't own it. */
    resolve(name: string, subcommand: string | null): ResolvedCommand | null;
    component(plugin: string, handler: string): ComponentEntry | undefined;
}
