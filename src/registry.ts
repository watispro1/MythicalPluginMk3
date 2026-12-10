import { DefinitionError } from "./errors";
import { validatePlugin, validateRegistry } from "./validate";
import { dependenciesOf, orderPlugins } from "./dependencies";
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

export interface RegistryOptions {
  /** Command names the host bot registers itself; a plugin using one is a definition error. */
  readonly reservedCommands?: readonly string[];
}

/**
 * The checked set of plugins and lookup tables built from them. Construction
 * throws one DefinitionError listing every problem in every plugin.
 */
export class PluginRegistry {
  /** Every plugin, dependencies before the plugins that need them, otherwise in the order given. */
  readonly plugins: readonly Plugin[];
  private readonly byName = new Map<string, Plugin>();
  private readonly commands = new Map<string, CommandEntry>();
  private readonly components = new Map<string, ComponentEntry>();

  constructor(plugins: readonly unknown[], options: RegistryOptions = {}) {
    const issues = plugins.flatMap((p) => validatePlugin(p));
    const valid = plugins as readonly Plugin[];
    if (!issues.length) issues.push(...validateRegistry(valid, options.reservedCommands));
    if (issues.length) throw new DefinitionError("Plugins failed to load", issues);

    this.plugins = Object.freeze([...orderPlugins(valid).ordered]);
    for (const plugin of this.plugins) {
      this.byName.set(plugin.name, plugin);
      for (const command of plugin.definition.commands ?? []) this.commands.set(command.name, { plugin, command });
      for (const component of plugin.definition.components ?? []) {
        this.components.set(`${plugin.name}/${component.name}`, { plugin, component });
      }
    }
  }

  get(name: string): Plugin | undefined {
    return this.byName.get(name);
  }

  /** The plugins `name` lists in dependsOn. */
  dependencies(name: string): string[] {
    const plugin = this.get(name);
    return plugin ? [...dependenciesOf(plugin)] : [];
  }

  /** The plugins that list `name` in dependsOn. */
  dependents(name: string): string[] {
    return this.plugins.filter((p) => dependenciesOf(p).includes(name)).map((p) => p.name);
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
    return entry ? resolveEntry(entry, subcommand) : null;
  }

  component(plugin: string, handler: string): ComponentEntry | undefined {
    return this.components.get(`${plugin}/${handler}`);
  }

  allComponents(): ComponentEntry[] {
    return [...this.components.values()];
  }
}

/** The subcommand of an entry already looked up, or null when the entry has subcommands and none matches. */
export function resolveEntry(entry: CommandEntry, subcommand: string | null): ResolvedCommand | null {
  const name = entry.command.name;
  const subs = entry.command.subcommands ?? [];
  if (!subs.length) return { plugin: entry.plugin, command: entry.command, subcommand: null, path: name };
  const sub = subs.find((s) => s.name === subcommand);
  if (!sub) return null;
  return { plugin: entry.plugin, command: entry.command, subcommand: sub, path: `${name} ${sub.name}` };
}
