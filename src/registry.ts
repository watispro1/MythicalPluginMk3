import { DefinitionError } from "./errors";
import { validatePlugin, validateRegistry } from "./validate";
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
export class PluginRegistry {
  readonly plugins: readonly Plugin[];
  private readonly commands = new Map<string, CommandEntry>();
  private readonly components = new Map<string, ComponentEntry>();

  constructor(plugins: readonly unknown[]) {
    const issues = plugins.flatMap((p) => validatePlugin(p));
    const valid = plugins as readonly Plugin[];
    if (!issues.length) issues.push(...validateRegistry(valid));
    if (issues.length) throw new DefinitionError("Plugins failed to load", issues);

    this.plugins = Object.freeze([...valid]);
    for (const plugin of valid) {
      for (const command of plugin.definition.commands ?? []) this.commands.set(command.name, { plugin, command });
      for (const component of plugin.definition.components ?? []) {
        this.components.set(`${plugin.name}/${component.name}`, { plugin, component });
      }
    }
  }

  get(name: string): Plugin | undefined {
    return this.plugins.find((p) => p.name === name);
  }

  commandNames(): string[] {
    return [...this.commands.keys()];
  }

  hasCommand(name: string): boolean {
    return this.commands.has(name);
  }

  command(name: string): CommandEntry | undefined {
    return this.commands.get(name);
  }

  allCommands(): CommandEntry[] {
    return [...this.commands.values()];
  }

  /** The command plus subcommand an interaction names, or null when this registry doesn't own it. */
  resolve(name: string, subcommand: string | null): ResolvedCommand | null {
    const entry = this.commands.get(name);
    if (!entry) return null;
    const subs = entry.command.subcommands ?? [];
    if (!subs.length) return { plugin: entry.plugin, command: entry.command, subcommand: null, path: name };
    const sub = subs.find((s) => s.name === subcommand);
    if (!sub) return null;
    return { plugin: entry.plugin, command: entry.command, subcommand: sub, path: `${name} ${sub.name}` };
  }

  component(plugin: string, handler: string): ComponentEntry | undefined {
    return this.components.get(`${plugin}/${handler}`);
  }
}
