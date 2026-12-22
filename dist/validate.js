"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PLUGIN_NAME = exports.COMMAND_NAME = void 0;
exports.validatePlugin = validatePlugin;
exports.validateRegistry = validateRegistry;
const types_1 = require("./types");
const customId_1 = require("./customId");
const permissions_1 = require("./permissions");
const dependencies_1 = require("./dependencies");
const semver_1 = require("./semver");
/** Discord's rule for command and option names, restricted to lowercase. */
exports.COMMAND_NAME = /^[-_\p{Ll}\p{N}]{1,32}$/u;
exports.PLUGIN_NAME = /^[a-z][a-z0-9-]{0,31}$/;
const HANDLER_NAME = /^[a-z0-9-]{1,32}$/;
const MAX_SUBCOMMANDS = 25;
const MAX_ALIASES = 20;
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
function checkSubcommandGroup(issues, path, group, seenTop) {
    const where = `${path} > group ${String(group.name)}`;
    if (typeof group.name !== "string" || !exports.COMMAND_NAME.test(group.name))
        issues.push({ path: where, message: "name must be 1-32 lowercase letters, digits, - or _" });
    else if (seenTop.has(group.name))
        issues.push({ path: where, message: "duplicate subcommand or group name" });
    else
        seenTop.add(group.name);
    checkDescription(issues, where, group.description);
    checkGates(issues, where, group);
    const subs = Array.isArray(group.subcommands) ? group.subcommands : [];
    if (!subs.length)
        issues.push({ path: where, message: "must have at least one subcommand" });
    if (subs.length > MAX_SUBCOMMANDS)
        issues.push({ path: where, message: `has ${subs.length} subcommands; Discord allows ${MAX_SUBCOMMANDS}` });
    const seen = new Set();
    for (const sub of subs)
        checkSubcommand(issues, where, sub, seen);
}
function checkCommand(issues, path, command) {
    const where = `${path} > command ${String(command.name)}`;
    if (typeof command.name !== "string" || !exports.COMMAND_NAME.test(command.name))
        issues.push({ path: where, message: "name must be 1-32 lowercase letters, digits, - or _" });
    checkDescription(issues, where, command.description);
    checkGates(issues, where, command);
    const subs = command.subcommands ?? [];
    const groups = command.subcommandGroups ?? [];
    const hasChildren = subs.length > 0 || groups.length > 0;
    if (hasChildren && command.run)
        issues.push({ path: where, message: "set either run or subcommands/subcommandGroups, not both" });
    if (!hasChildren && typeof command.run !== "function")
        issues.push({ path: where, message: "needs a run function or at least one subcommand" });
    if (subs.length + groups.length > MAX_SUBCOMMANDS) {
        issues.push({ path: where, message: `has ${subs.length + groups.length} subcommands/groups; Discord allows ${MAX_SUBCOMMANDS}` });
    }
    if (hasChildren && command.options)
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
    for (const group of groups)
        checkSubcommandGroup(issues, where, group, seen);
}
function checkMessageCommand(issues, path, command) {
    const where = `${path} > messageCommand ${String(command.name)}`;
    if (typeof command.name !== "string" || !exports.COMMAND_NAME.test(command.name))
        issues.push({ path: where, message: "name must be 1-32 lowercase letters, digits, - or _" });
    if (command.description !== undefined)
        checkDescription(issues, where, command.description);
    if (command.usage !== undefined && (typeof command.usage !== "string" || command.usage.length < 1 || command.usage.length > 100)) {
        issues.push({ path: `${where} > usage`, message: "must be 1-100 characters" });
    }
    if (typeof command.run !== "function")
        issues.push({ path: where, message: "run must be a function" });
    if (command.guildOnly !== undefined && typeof command.guildOnly !== "boolean")
        issues.push({ path: where, message: "guildOnly must be true or false" });
    if (command.aliases !== undefined) {
        if (!Array.isArray(command.aliases))
            issues.push({ path: `${where} > aliases`, message: "must be an array of names" });
        else {
            if (command.aliases.length > MAX_ALIASES)
                issues.push({ path: `${where} > aliases`, message: `has ${command.aliases.length} aliases; the limit is ${MAX_ALIASES}` });
            const seen = new Set([command.name]);
            for (const alias of command.aliases) {
                if (typeof alias !== "string" || !exports.COMMAND_NAME.test(alias))
                    issues.push({ path: `${where} > aliases`, message: "each alias must be 1-32 lowercase letters, digits, - or _" });
                else if (seen.has(alias))
                    issues.push({ path: `${where} > aliases`, message: `alias "${alias}" is the command name or listed twice` });
                else
                    seen.add(alias);
            }
        }
    }
    checkGates(issues, where, command);
}
function checkContextMenu(issues, path, menu) {
    const where = `${path} > contextMenu ${String(menu.name)}`;
    if (typeof menu.name !== "string" || menu.name.trim().length < 1 || menu.name.length > 32) {
        issues.push({ path: where, message: "name must be 1-32 characters" });
    }
    if (menu.kind !== "user" && menu.kind !== "message") {
        issues.push({ path: where, message: 'kind must be "user" or "message"' });
    }
    if (typeof menu.run !== "function")
        issues.push({ path: where, message: "run must be a function" });
    if (menu.guildOnly !== undefined && typeof menu.guildOnly !== "boolean")
        issues.push({ path: where, message: "guildOnly must be true or false" });
    checkGates(issues, where, menu);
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
    const messageNames = new Set();
    for (const command of def.messageCommands ?? []) {
        checkMessageCommand(issues, path, command);
        const names = [command.name, ...(Array.isArray(command.aliases) ? command.aliases : [])];
        for (const name of names) {
            if (typeof name !== "string")
                continue;
            if (messageNames.has(name))
                issues.push({ path: `${path} > messageCommand ${String(command.name)}`, message: `message command name or alias "${name}" is used twice` });
            else
                messageNames.add(name);
        }
    }
    const menuKeys = new Set();
    for (const menu of def.contextMenus ?? []) {
        checkContextMenu(issues, path, menu);
        const key = `${String(menu.kind)}:${String(menu.name)}`;
        if (menuKeys.has(key))
            issues.push({ path: `${path} > contextMenu ${String(menu.name)}`, message: `duplicate ${String(menu.kind)} context menu name` });
        menuKeys.add(key);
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
    for (const hook of ["provides", "onLoad", "onReady", "onUnload", "onEnable", "onDisable", "onConfigChange", "onError", "validateConfig"]) {
        if (def[hook] !== undefined && typeof def[hook] !== "function")
            issues.push({ path: `${path} > ${hook}`, message: "must be a function" });
    }
    issues.push(...(0, dependencies_1.checkDependencySpecs)(plugin, exports.PLUGIN_NAME));
    if (def.version !== undefined && (typeof def.version !== "string" || (0, semver_1.parseVersion)(def.version) === null)) {
        issues.push({ path: `${path} > version`, message: "must be a semver version such as 1.2.0" });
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
    const messageOwners = new Map();
    const menuOwners = new Map();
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
        for (const command of plugin.definition.messageCommands ?? []) {
            const where = `plugin ${plugin.name} > messageCommand ${command.name}`;
            const names = [command.name, ...(command.aliases ?? [])];
            for (const name of names) {
                const owner = messageOwners.get(name);
                if (owner)
                    issues.push({ path: where, message: `message command name or alias "${name}" is defined by both plugin ${owner} and plugin ${plugin.name}` });
                else
                    messageOwners.set(name, plugin.name);
            }
        }
        for (const menu of plugin.definition.contextMenus ?? []) {
            const where = `plugin ${plugin.name} > contextMenu ${menu.name}`;
            const key = `${menu.kind}:${menu.name}`;
            const owner = menuOwners.get(key);
            if (owner)
                issues.push({ path: where, message: `${menu.kind} context menu "${menu.name}" is defined by both plugin ${owner} and plugin ${plugin.name}` });
            else
                menuOwners.set(key, plugin.name);
        }
    }
    if (!issues.length)
        issues.push(...(0, dependencies_1.orderPlugins)(plugins).issues);
    return issues;
}
