import { DefinitionError } from "./errors";
import { validatePlugin, validateRegistry } from "./validate";
import { dependenciesOf, orderPlugins } from "./dependencies";
import type {
  CommandDefinition,
  ComponentDefinition,
  ContextMenuDefinition,
  MessageCommandDefinition,
  ContextMenuKind,
  Plugin,
  SubcommandDefinition,
  SubcommandGroupDefinition,
} from "./types";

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

export interface MessageCommandEntry {
  readonly plugin: Plugin;
  readonly command: MessageCommandDefinition;
}

/** A message command lookup, with the canonical name and the alias or name the member typed. */
export interface ResolvedMessageCommand extends MessageCommandEntry {
  readonly matchedName: string;
  /** Path for overrides, cooldowns and metrics: "message ping". */
  readonly path: string;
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
export class PluginRegistry {
  /** Every plugin, dependencies before the plugins that need them, otherwise in the order given. */
  readonly plugins: readonly Plugin[];
  private readonly byName = new Map<string, Plugin>();
  private readonly commands = new Map<string, CommandEntry>();
  private readonly messageCommands = new Map<string, MessageCommandEntry>();
  private readonly messageLookup = new Map<string, MessageCommandEntry>();
  private readonly contextMenus = new Map<string, ContextMenuEntry>();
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
      for (const command of plugin.definition.messageCommands ?? []) {
        const entry: MessageCommandEntry = { plugin, command };
        this.messageCommands.set(command.name, entry);
        for (const name of [command.name, ...(command.aliases ?? [])]) this.messageLookup.set(name, entry);
      }
      for (const contextMenu of plugin.definition.contextMenus ?? []) {
        this.contextMenus.set(`${contextMenu.kind}:${contextMenu.name}`, { plugin, contextMenu });
      }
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

  /** The command plus optional group and subcommand an interaction names, or null when this registry doesn't own it. */
  resolve(name: string, subcommand: string | null, group: string | null = null): ResolvedCommand | null {
    const entry = this.commands.get(name);
    return entry ? resolveEntry(entry, subcommand, group) : null;
  }

  /** A message command by its real name (not an alias). */
  messageCommand(name: string): MessageCommandEntry | undefined {
    return this.messageCommands.get(name);
  }

  allMessageCommands(): MessageCommandEntry[] {
    return [...this.messageCommands.values()];
  }

  /** Look up a message command by name or alias, case-insensitively; `matchedName` keeps the typed case. */
  resolveMessageCommand(name: string): ResolvedMessageCommand | null {
    if (typeof name !== "string") return null;
    const entry = this.messageLookup.get(name.toLowerCase());
    if (!entry) return null;
    return { ...entry, matchedName: name, path: `message ${entry.command.name}` };
  }

  contextMenu(kind: ContextMenuKind, name: string): ContextMenuEntry | undefined {
    return this.contextMenus.get(`${kind}:${name}`);
  }

  allContextMenus(): ContextMenuEntry[] {
    return [...this.contextMenus.values()];
  }

  component(plugin: string, handler: string): ComponentEntry | undefined {
    return this.components.get(`${plugin}/${handler}`);
  }

  allComponents(): ComponentEntry[] {
    return [...this.components.values()];
  }
}

/** The subcommand (and optional group) of an entry already looked up, or null when none matches. */
export function resolveEntry(entry: CommandEntry, subcommand: string | null, group: string | null = null): ResolvedCommand | null {
  const name = entry.command.name;
  const subs = entry.command.subcommands ?? [];
  const groups = entry.command.subcommandGroups ?? [];
  if (!subs.length && !groups.length) return { plugin: entry.plugin, command: entry.command, group: null, subcommand: null, path: name };
  if (group) {
    const foundGroup = groups.find((g) => g.name === group);
    if (!foundGroup) return null;
    const sub = foundGroup.subcommands.find((s) => s.name === subcommand);
    if (!sub) return null;
    return { plugin: entry.plugin, command: entry.command, group: foundGroup, subcommand: sub, path: `${name} ${foundGroup.name} ${sub.name}` };
  }
  const sub = subs.find((s) => s.name === subcommand);
  if (!sub) return null;
  return { plugin: entry.plugin, command: entry.command, group: null, subcommand: sub, path: `${name} ${sub.name}` };
}
