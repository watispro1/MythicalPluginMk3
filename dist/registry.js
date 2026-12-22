"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PluginRegistry = void 0;
exports.resolveEntry = resolveEntry;
const errors_1 = require("./errors");
const validate_1 = require("./validate");
const dependencies_1 = require("./dependencies");
/**
 * The checked set of plugins and lookup tables built from them. Construction
 * throws one DefinitionError listing every problem in every plugin.
 */
class PluginRegistry {
    /** Every plugin, dependencies before the plugins that need them, otherwise in the order given. */
    plugins;
    byName = new Map();
    commands = new Map();
    messageCommands = new Map();
    messageLookup = new Map();
    contextMenus = new Map();
    components = new Map();
    constructor(plugins, options = {}) {
        const issues = plugins.flatMap((p) => (0, validate_1.validatePlugin)(p));
        const valid = plugins;
        if (!issues.length)
            issues.push(...(0, validate_1.validateRegistry)(valid, options.reservedCommands));
        if (issues.length)
            throw new errors_1.DefinitionError("Plugins failed to load", issues);
        this.plugins = Object.freeze([...(0, dependencies_1.orderPlugins)(valid).ordered]);
        for (const plugin of this.plugins) {
            this.byName.set(plugin.name, plugin);
            for (const command of plugin.definition.commands ?? [])
                this.commands.set(command.name, { plugin, command });
            for (const command of plugin.definition.messageCommands ?? []) {
                const entry = { plugin, command };
                this.messageCommands.set(command.name, entry);
                for (const name of [command.name, ...(command.aliases ?? [])])
                    this.messageLookup.set(name, entry);
            }
            for (const contextMenu of plugin.definition.contextMenus ?? []) {
                this.contextMenus.set(`${contextMenu.kind}:${contextMenu.name}`, { plugin, contextMenu });
            }
            for (const component of plugin.definition.components ?? []) {
                this.components.set(`${plugin.name}/${component.name}`, { plugin, component });
            }
        }
    }
    get(name) {
        return this.byName.get(name);
    }
    /** The plugins `name` lists in dependsOn. */
    dependencies(name) {
        const plugin = this.get(name);
        return plugin ? [...(0, dependencies_1.dependenciesOf)(plugin)] : [];
    }
    /** The plugins that list `name` in dependsOn. */
    dependents(name) {
        return this.plugins.filter((p) => (0, dependencies_1.dependenciesOf)(p).includes(name)).map((p) => p.name);
    }
    commandNames() {
        return [...this.commands.keys()];
    }
    hasCommand(name) {
        return this.commands.has(name);
    }
    command(name) {
        return this.commands.get(name);
    }
    allCommands() {
        return [...this.commands.values()];
    }
    /** The command plus optional group and subcommand an interaction names, or null when this registry doesn't own it. */
    resolve(name, subcommand, group = null) {
        const entry = this.commands.get(name);
        return entry ? resolveEntry(entry, subcommand, group) : null;
    }
    /** A message command by its real name (not an alias). */
    messageCommand(name) {
        return this.messageCommands.get(name);
    }
    allMessageCommands() {
        return [...this.messageCommands.values()];
    }
    /** Look up a message command by name or alias, case-insensitively; `matchedName` keeps the typed case. */
    resolveMessageCommand(name) {
        if (typeof name !== "string")
            return null;
        const entry = this.messageLookup.get(name.toLowerCase());
        if (!entry)
            return null;
        return { ...entry, matchedName: name, path: `message ${entry.command.name}` };
    }
    contextMenu(kind, name) {
        return this.contextMenus.get(`${kind}:${name}`);
    }
    allContextMenus() {
        return [...this.contextMenus.values()];
    }
    component(plugin, handler) {
        return this.components.get(`${plugin}/${handler}`);
    }
    allComponents() {
        return [...this.components.values()];
    }
}
exports.PluginRegistry = PluginRegistry;
/** The subcommand (and optional group) of an entry already looked up, or null when none matches. */
function resolveEntry(entry, subcommand, group = null) {
    const name = entry.command.name;
    const subs = entry.command.subcommands ?? [];
    const groups = entry.command.subcommandGroups ?? [];
    if (!subs.length && !groups.length)
        return { plugin: entry.plugin, command: entry.command, group: null, subcommand: null, path: name };
    if (group) {
        const foundGroup = groups.find((g) => g.name === group);
        if (!foundGroup)
            return null;
        const sub = foundGroup.subcommands.find((s) => s.name === subcommand);
        if (!sub)
            return null;
        return { plugin: entry.plugin, command: entry.command, group: foundGroup, subcommand: sub, path: `${name} ${foundGroup.name} ${sub.name}` };
    }
    const sub = subs.find((s) => s.name === subcommand);
    if (!sub)
        return null;
    return { plugin: entry.plugin, command: entry.command, group: null, subcommand: sub, path: `${name} ${sub.name}` };
}
