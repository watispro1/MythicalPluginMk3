"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CONFIG_NAMES = void 0;
exports.pluginsFromModule = pluginsFromModule;
exports.loadModule = loadModule;
exports.validatePlugins = validatePlugins;
exports.formatValidateResult = formatValidateResult;
/** `mythical validate`: load plugin modules and check every definition without a client. */
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const node_url_1 = require("node:url");
const errors_1 = require("../errors");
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
/** Plugins exported by a module, either as a config object (`plugins: [...]`) or as plugin exports. */
function pluginsFromModule(mod) {
    const configLike = [mod["plugins"], isRecord(mod["default"]) ? mod["default"]["plugins"] : undefined].find((value) => Array.isArray(value));
    if (configLike !== undefined) {
        if (!Array.isArray(configLike))
            throw new Error("plugins must be an array");
        const reservedRaw = mod["reservedCommands"] ?? (isRecord(mod["default"]) ? mod["default"]["reservedCommands"] : undefined);
        if (reservedRaw !== undefined && (!Array.isArray(reservedRaw) || reservedRaw.some((v) => typeof v !== "string"))) {
            throw new Error("reservedCommands must be an array of command names");
        }
        return { plugins: configLike, reservedCommands: reservedRaw ?? [] };
    }
    const plugins = [];
    const add = (value) => {
        if ((0, types_1.isPlugin)(value))
            plugins.push(value);
        else if (isPluginList(value))
            plugins.push(...value);
    };
    add(mod["default"]);
    for (const [key, value] of Object.entries(mod)) {
        if (key !== "default")
            add(value);
    }
    if (!plugins.length)
        throw new Error("no plugins exported (export plugins, a default plugin, or a config object with a plugins array)");
    return { plugins, reservedCommands: [] };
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
async function validatePlugins(options) {
    const paths = options.paths.length ? [...options.paths] : exports.CONFIG_NAMES.filter((name) => (0, node_fs_1.existsSync)((0, node_path_1.resolve)(options.cwd, name))).slice(0, 1);
    if (!paths.length) {
        return { ok: false, plugins: [], issues: [], loadErrors: [`no plugin files given and no mythical.config.ts/.js/.mjs/.cjs found in ${options.cwd}`] };
    }
    const plugins = [];
    const reserved = [];
    const loadErrors = [];
    for (const file of paths) {
        try {
            const loaded = pluginsFromModule(await loadModule(file, options.cwd));
            plugins.push(...loaded.plugins);
            reserved.push(...loaded.reservedCommands);
        }
        catch (error) {
            loadErrors.push(error instanceof Error ? error.message : String(error));
        }
    }
    if (loadErrors.length)
        return { ok: false, plugins: [], issues: [], loadErrors };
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
