"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CONFIG_NAMES = void 0;
exports.pluginsFromModule = pluginsFromModule;
exports.loadModule = loadModule;
exports.validatePlugins = validatePlugins;
exports.formatValidateResult = formatValidateResult;
/** `mythical validate`: load plugin, app and handler modules and check every definition without a client. */
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_url_1 = require("node:url");
const errors_1 = require("../errors");
const app_1 = require("../app");
const types_1 = require("../types");
const validate_1 = require("../validate");
// Keep a native dynamic import in the CommonJS build so .mjs and .ts modules
// load the way Node loads them (tsc would turn import() into require()).
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const importModule = new Function("specifier", "return import(specifier)");
function isRecord(value) {
    return typeof value === "object" && value !== null;
}
function isPluginList(value) {
    return Array.isArray(value) && value.every((entry) => (0, types_1.isPlugin)(entry));
}
/** An app definition, or a plain object with app keys, from a config module's `app` export. */
function asApp(value) {
    if (!isRecord(value) || Array.isArray(value))
        return null;
    const keys = ["commands", "messageCommands", "contextMenus", "components", "events", "config", "name"];
    return keys.some((k) => k in value) ? value : null;
}
function asArray(value, key) {
    if (!Array.isArray(value))
        throw new Error(`${key} must be an array`);
    return value;
}
/** App pieces from a config module: `export const commands = [...]`, `components`, `contextMenus`, `events`. */
function collectAppExports(source, apps) {
    const app = asApp(source["app"]);
    if (app)
        apps.push(app);
    if (source["commands"] !== undefined)
        apps.push({ commands: asArray(source["commands"], "commands") });
    if (source["messageCommands"] !== undefined)
        apps.push({ messageCommands: asArray(source["messageCommands"], "messageCommands") });
    if (source["contextMenus"] !== undefined)
        apps.push({ contextMenus: asArray(source["contextMenus"], "contextMenus") });
    if (source["components"] !== undefined)
        apps.push({ components: asArray(source["components"], "components") });
    const events = source["events"];
    if (events !== undefined) {
        if (!isRecord(events) || Array.isArray(events))
            throw new Error("events must be an object of handlers");
        apps.push({ events });
    }
}
/**
 * Plugins and standalone handlers exported by a module: a config object
 * (`plugins`, optional `app`, `commands`, `reservedCommands`), or plugin and
 * handler exports directly.
 */
function pluginsFromModule(mod) {
    const apps = [];
    const defaultObj = isRecord(mod["default"]) ? mod["default"] : null;
    const configLike = [mod["plugins"], defaultObj?.["plugins"]].find((value) => Array.isArray(value));
    if (configLike !== undefined) {
        if (!Array.isArray(configLike))
            throw new Error("plugins must be an array");
        const reservedRaw = mod["reservedCommands"] ?? defaultObj?.["reservedCommands"];
        if (reservedRaw !== undefined && (!Array.isArray(reservedRaw) || reservedRaw.some((v) => typeof v !== "string"))) {
            throw new Error("reservedCommands must be an array of command names");
        }
        collectAppExports(mod, apps);
        if (defaultObj)
            collectAppExports(defaultObj, apps);
        return { plugins: configLike, app: apps, reservedCommands: reservedRaw ?? [] };
    }
    const plugins = [];
    const consider = (value) => {
        if ((0, types_1.isPlugin)(value))
            plugins.push(value);
        else if (isPluginList(value))
            plugins.push(...value);
        else if ((0, types_1.isCommandDefinition)(value))
            apps.push({ commands: [value] });
        else if ((0, types_1.isMessageCommandDefinition)(value))
            apps.push({ messageCommands: [value] });
        else if ((0, types_1.isComponentDefinition)(value))
            apps.push({ components: [value] });
        else if ((0, types_1.isContextMenuDefinition)(value))
            apps.push({ contextMenus: [value] });
        else if ((0, types_1.isEventsDefinition)(value))
            apps.push({ events: value });
        else if ((0, app_1.isAppDefinition)(value))
            apps.push(value);
    };
    consider(mod["default"]);
    for (const [key, value] of Object.entries(mod)) {
        if (key === "default")
            continue;
        consider(value);
    }
    if (!plugins.length && !apps.length) {
        throw new Error("no plugins or handlers exported (export plugins, a command, a message command, a component, a context menu, an events map, or a config object with a plugins array)");
    }
    return { plugins, app: apps, reservedCommands: [] };
}
const TS_HINT = "This Node version cannot load TypeScript files; use Node 22.18 or newer, or pass a .js, .mjs or .cjs file.";
async function loadModule(file, cwd) {
    const abs = (0, node_path_1.resolve)(cwd, file);
    if (!(0, node_fs_1.existsSync)(abs))
        throw new Error(`file not found: ${file}`);
    try {
        return await importModule((0, node_url_1.pathToFileURL)(abs).href);
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const code = error?.code;
        const hint = (0, node_path_1.extname)(abs) === ".ts" && code === "ERR_UNKNOWN_FILE_EXTENSION" ? `\n${TS_HINT}` : "";
        throw new Error(`could not load ${file}: ${message}${hint}`, { cause: error });
    }
}
/** The default config names, in the order they are tried. */
exports.CONFIG_NAMES = ["mythical.config.ts", "mythical.config.js", "mythical.config.mjs", "mythical.config.cjs"];
/** Combines app pieces from several files into one app definition. Null when there are none. */
function mergeApps(pieces) {
    if (!pieces.length)
        return null;
    const events = {};
    for (const piece of pieces)
        Object.assign(events, piece.events ?? {});
    const merged = {
        commands: pieces.flatMap((p) => p.commands ?? []),
        messageCommands: pieces.flatMap((p) => p.messageCommands ?? []),
        contextMenus: pieces.flatMap((p) => p.contextMenus ?? []),
        components: pieces.flatMap((p) => p.components ?? []),
        events,
    };
    const name = pieces.find((p) => p.name !== undefined)?.name;
    const config = pieces.find((p) => p.config !== undefined)?.config;
    if (name !== undefined)
        merged.name = name;
    if (config !== undefined)
        merged.config = config;
    return merged;
}
async function validatePlugins(options) {
    const paths = options.paths.length ? [...options.paths] : exports.CONFIG_NAMES.filter((name) => (0, node_fs_1.existsSync)((0, node_path_1.resolve)(options.cwd, name))).slice(0, 1);
    if (!paths.length) {
        return { ok: false, plugins: [], issues: [], loadErrors: [`no plugin files given and no mythical.config.ts/.js/.mjs/.cjs found in ${options.cwd}`] };
    }
    const plugins = [];
    const appPieces = [];
    const reserved = [];
    const loadErrors = [];
    for (const file of paths) {
        try {
            const loaded = pluginsFromModule(await loadModule(file, options.cwd));
            plugins.push(...loaded.plugins);
            appPieces.push(...loaded.app);
            reserved.push(...loaded.reservedCommands);
        }
        catch (error) {
            loadErrors.push(error instanceof Error ? error.message : String(error));
        }
    }
    if (loadErrors.length)
        return { ok: false, plugins: [], issues: [], loadErrors };
    const app = mergeApps(appPieces);
    if (app)
        plugins.push((0, app_1.appToPlugin)(app));
    const issues = [];
    for (const plugin of plugins)
        issues.push(...(0, validate_1.validatePlugin)(plugin));
    if (!issues.length)
        issues.push(...(0, validate_1.validateRegistry)(plugins, reserved));
    const names = plugins.map((p) => ((0, types_1.isPlugin)(p) ? p.name : "(invalid)"));
    return { ok: issues.length === 0, plugins: names, issues, loadErrors: [] };
}
function formatValidateResult(result) {
    if (result.loadErrors.length) {
        return { text: `${result.loadErrors.map((e) => `Error: ${e}`).join("\n")}\n`, stream: "stderr" };
    }
    if (result.issues.length) {
        const count = result.issues.length;
        return { text: `${count} plugin problem${count === 1 ? "" : "s"}:\n${(0, errors_1.formatIssues)(result.issues)}\n`, stream: "stderr" };
    }
    return { text: `Valid: ${result.plugins.length} plugin${result.plugins.length === 1 ? "" : "s"} (${result.plugins.join(", ")}).\n`, stream: "stdout" };
}
