"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PLUGIN_NAME = exports.COMMAND_NAME = void 0;
exports.validatePlugin = validatePlugin;
exports.validateRegistry = validateRegistry;
const types_1 = require("./types");
const customId_1 = require("./customId");
const permissions_1 = require("./permissions");
const dependencies_1 = require("./dependencies");
/** Discord's rule for command and option names, restricted to lowercase. */
exports.COMMAND_NAME = /^[-_\p{Ll}\p{N}]{1,32}$/u;
exports.PLUGIN_NAME = /^[a-z][a-z0-9-]{0,31}$/;
const HANDLER_NAME = /^[a-z0-9-]{1,32}$/;
const MAX_SUBCOMMANDS = 25;
const MAX_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
function checkDescription(issues, path, description) {
    if (typeof description !== "string" || description.length < 1 || description.length > 100) {
        issues.push({ path, message: "description must be 1-100 characters" });
    }
}
function checkGates(issues, path, def) {
    if (def.level !== undefined) {
        const known = typeof def.level === "string" && def.level in permissions_1.LEVELS;
        const numeric = typeof def.level === "number" && Number.isInteger(def.level) && def.level >= 0 && def.level <= permissions_1.LEVELS.developer;
        if (!known && !numeric)
            issues.push({ path: `${path} > level`, message: `must be one of ${Object.keys(permissions_1.LEVELS).join(", ")} or 0-${permissions_1.LEVELS.developer}` });
    }
    if (def.cooldown !== undefined) {
        const c = def.cooldown;
        const ms = typeof c === "number" ? c : typeof c === "object" && c !== null ? c.ms : NaN;
        if (!Number.isInteger(ms) || ms < 0 || ms > MAX_COOLDOWN_MS)
            issues.push({ path: `${path} > cooldown`, message: "must be a whole number of milliseconds from 0 to 7 days" });
        const scope = typeof c === "object" && c !== null ? c.scope : undefined;
        if (scope !== undefined && !["user", "guild", "channel", "global"].includes(scope)) {
            issues.push({ path: `${path} > cooldown`, message: `unknown scope "${String(scope)}"` });
        }
    }
    if (def.premiumOnly !== undefined && typeof def.premiumOnly !== "boolean")
        issues.push({ path: `${path} > premiumOnly`, message: "must be true or false" });
}
function checkSubcommand(issues, path, sub, seen) {
    const where = `${path} > subcommand ${String(sub.name)}`;
    if (typeof sub.name !== "string" || !exports.COMMAND_NAME.test(sub.name))
        issues.push({ path: where, message: "name must be 1-32 lowercase letters, digits, - or _" });
    else if (seen.has(sub.name))
        issues.push({ path: where, message: "duplicate subcommand name" });
    else
        seen.add(sub.name);
    checkDescription(issues, where, sub.description);
    if (typeof sub.run !== "function")
        issues.push({ path: where, message: "run must be a function" });
    if (sub.options !== undefined && typeof sub.options !== "function")
        issues.push({ path: where, message: "options must be a function of the subcommand builder" });
    checkGates(issues, where, sub);
}
function checkCommand(issues, path, command) {
    const where = `${path} > command ${String(command.name)}`;
    if (typeof command.name !== "string" || !exports.COMMAND_NAME.test(command.name))
        issues.push({ path: where, message: "name must be 1-32 lowercase letters, digits, - or _" });
    checkDescription(issues, where, command.description);
    checkGates(issues, where, command);
    const subs = command.subcommands ?? [];
    if (subs.length && command.run)
        issues.push({ path: where, message: "set either run or subcommands, not both" });
    if (!subs.length && typeof command.run !== "function")
        issues.push({ path: where, message: "needs a run function or at least one subcommand" });
    if (subs.length > MAX_SUBCOMMANDS)
        issues.push({ path: where, message: `has ${subs.length} subcommands; Discord allows ${MAX_SUBCOMMANDS}` });
    if (subs.length && command.options)
        issues.push({ path: where, message: "options belong on each subcommand when a command has subcommands" });
    if (command.options !== undefined && typeof command.options !== "function")
        issues.push({ path: where, message: "options must be a function of the command builder" });
    if (command.autocomplete !== undefined && typeof command.autocomplete !== "function")
        issues.push({ path: where, message: "autocomplete must be a function" });
    if (command.guildOnly !== undefined && typeof command.guildOnly !== "boolean")
        issues.push({ path: where, message: "guildOnly must be true or false" });
    const seen = new Set();
    for (const sub of subs)
        checkSubcommand(issues, where, sub, seen);
}
function checkComponent(issues, path, component, pluginName) {
    const where = `${path} > component ${String(component.name)}`;
    if (typeof component.name !== "string" || !HANDLER_NAME.test(component.name))
        issues.push({ path: where, message: "name must be 1-32 lowercase letters, digits or -" });
    if (!Number.isInteger(component.version) || component.version < 1 || component.version > 9999)
        issues.push({ path: where, message: "version must be a whole number from 1 to 9999" });
    const accepted = new Set();
    for (const v of component.accepts ?? []) {
        if (!Number.isInteger(v) || v < 1 || v >= component.version)
            issues.push({ path: where, message: `accepts lists version ${String(v)}, which is not older than ${component.version}` });
        else if (accepted.has(v))
            issues.push({ path: where, message: `accepts lists version ${v} twice` });
        accepted.add(v);
    }
    if (component.ownerArg !== undefined && (!Number.isInteger(component.ownerArg) || component.ownerArg < 0)) {
        issues.push({ path: where, message: "ownerArg must be an argument index (0 or more)" });
    }
    if (typeof component.run !== "function")
        issues.push({ path: where, message: "run must be a function" });
    // A customId needs room for the prefix and at least one snowflake argument.
    if (`xxxxxxxx:${pluginName}:${String(component.name)}:v${component.version}:00000000000000000000`.length > customId_1.CUSTOM_ID_MAX) {
        issues.push({ path: where, message: "plugin and handler names leave no room for arguments in a 100-character customId" });
    }
    checkGates(issues, where, component);
}
/** Every problem in one plugin's definition. An empty list means it is valid. */
function validatePlugin(plugin) {
    const issues = [];
    if (!(0, types_1.isPlugin)(plugin))
        return [{ path: "plugin", message: "not created with definePlugin()" }];
    const def = plugin.definition;
    const path = `plugin ${String(def.name)}`;
    if (typeof def.name !== "string" || !exports.PLUGIN_NAME.test(def.name))
        issues.push({ path, message: "name must start with a letter and use 1-32 lowercase letters, digits or -" });
    for (const [key, f] of Object.entries(def.config ?? {})) {
        if (!f || typeof f.parse !== "function")
            issues.push({ path: `${path} > config ${key}`, message: "is not a field (use field.boolean(), field.number(), ...)" });
    }
    const commandNames = new Set();
    for (const command of def.commands ?? []) {
        checkCommand(issues, path, command);
        if (commandNames.has(command.name))
            issues.push({ path: `${path} > command ${command.name}`, message: "duplicate command name" });
        commandNames.add(command.name);
    }
    const componentNames = new Set();
    for (const component of def.components ?? []) {
        checkComponent(issues, path, component, def.name);
        if (componentNames.has(component.name))
            issues.push({ path: `${path} > component ${component.name}`, message: "duplicate component name" });
        componentNames.add(component.name);
    }
    for (const [event, handler] of Object.entries(def.events ?? {})) {
        if (typeof handler !== "function")
            issues.push({ path: `${path} > event ${event}`, message: "handler must be a function" });
    }
    for (const hook of ["onLoad", "onReady", "onUnload", "onEnable", "onDisable", "onConfigChange"]) {
        if (def[hook] !== undefined && typeof def[hook] !== "function")
            issues.push({ path: `${path} > ${hook}`, message: "must be a function" });
    }
    if (def.dependsOn !== undefined) {
        const deps = def.dependsOn;
        if (!Array.isArray(deps) || deps.some((d) => typeof d !== "string" || !exports.PLUGIN_NAME.test(d))) {
            issues.push({ path: `${path} > dependsOn`, message: "must be a list of plugin names" });
        }
        else if (deps.includes(def.name)) {
            issues.push({ path: `${path} > dependsOn`, message: "a plugin can't depend on itself" });
        }
    }
    if (def.canDisable !== undefined && typeof def.canDisable !== "boolean")
        issues.push({ path: `${path} > canDisable`, message: "must be true or false" });
    return issues;
}
/**
 * Problems that only show across plugins: one name used by two plugins, one
 * command name in two plugins or in a plugin and the host bot, and missing or
 * circular dependencies. Duplicates name both sources.
 */
function validateRegistry(plugins, reservedCommands = []) {
    const issues = [];
    const pluginAt = new Map();
    const commandOwners = new Map();
    const reserved = new Set(reservedCommands);
    for (const [index, plugin] of plugins.entries()) {
        const first = pluginAt.get(plugin.name);
        if (first !== undefined) {
            issues.push({ path: `plugin ${plugin.name}`, message: `the name is used by entries ${first + 1} and ${index + 1} of the plugin list` });
            continue;
        }
        pluginAt.set(plugin.name, index);
        for (const command of plugin.definition.commands ?? []) {
            const where = `plugin ${plugin.name} > command ${command.name}`;
            const owner = commandOwners.get(command.name);
            if (owner)
                issues.push({ path: where, message: `/${command.name} is defined by both plugin ${owner} and plugin ${plugin.name}` });
            else
                commandOwners.set(command.name, plugin.name);
            if (reserved.has(command.name))
                issues.push({ path: where, message: `/${command.name} is defined by plugin ${plugin.name} and by the host bot (reservedCommands)` });
        }
    }
    if (!issues.length)
        issues.push(...(0, dependencies_1.orderPlugins)(plugins).issues);
    return issues;
}
