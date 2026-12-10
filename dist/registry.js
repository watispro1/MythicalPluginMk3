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
    /** The command plus subcommand an interaction names, or null when this registry doesn't own it. */
    resolve(name, subcommand) {
        const entry = this.commands.get(name);
        return entry ? resolveEntry(entry, subcommand) : null;
    }
    component(plugin, handler) {
        return this.components.get(`${plugin}/${handler}`);
    }
    allComponents() {
        return [...this.components.values()];
    }
}
exports.PluginRegistry = PluginRegistry;
/** The subcommand of an entry already looked up, or null when the entry has subcommands and none matches. */
function resolveEntry(entry, subcommand) {
    const name = entry.command.name;
    const subs = entry.command.subcommands ?? [];
    if (!subs.length)
        return { plugin: entry.plugin, command: entry.command, subcommand: null, path: name };
    const sub = subs.find((s) => s.name === subcommand);
    if (!sub)
        return null;
    return { plugin: entry.plugin, command: entry.command, subcommand: sub, path: `${name} ${sub.name}` };
}
