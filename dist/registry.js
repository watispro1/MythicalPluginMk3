"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PluginRegistry = void 0;
const errors_1 = require("./errors");
const validate_1 = require("./validate");
/**
 * The checked set of plugins and lookup tables built from them. Construction
 * throws one DefinitionError listing every problem in every plugin.
 */
class PluginRegistry {
    plugins;
    commands = new Map();
    components = new Map();
    constructor(plugins) {
        const issues = plugins.flatMap((p) => (0, validate_1.validatePlugin)(p));
        const valid = plugins;
        if (!issues.length)
            issues.push(...(0, validate_1.validateRegistry)(valid));
        if (issues.length)
            throw new errors_1.DefinitionError("Plugins failed to load", issues);
        this.plugins = Object.freeze([...valid]);
        for (const plugin of valid) {
            for (const command of plugin.definition.commands ?? [])
                this.commands.set(command.name, { plugin, command });
            for (const component of plugin.definition.components ?? []) {
                this.components.set(`${plugin.name}/${component.name}`, { plugin, component });
            }
        }
    }
    get(name) {
        return this.plugins.find((p) => p.name === name);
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
        if (!entry)
            return null;
        const subs = entry.command.subcommands ?? [];
        if (!subs.length)
            return { plugin: entry.plugin, command: entry.command, subcommand: null, path: name };
        const sub = subs.find((s) => s.name === subcommand);
        if (!sub)
            return null;
        return { plugin: entry.plugin, command: entry.command, subcommand: sub, path: `${name} ${sub.name}` };
    }
    component(plugin, handler) {
        return this.components.get(`${plugin}/${handler}`);
    }
}
exports.PluginRegistry = PluginRegistry;
