"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.diffRemoteCommands = diffRemoteCommands;
exports.deployCommands = deployCommands;
exports.formatDiffResult = formatDiffResult;
exports.formatDeployResult = formatDeployResult;
/** CLI `diff` and `deploy`: inspect and sync Discord application commands from the CLI. */
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const discord_js_1 = require("discord.js");
const app_1 = require("../app");
const meta_1 = require("../meta");
const registry_1 = require("../registry");
const registration_1 = require("../registration");
const validate_1 = require("./validate");
const DEFAULT_CONFIG_FILES = ["ts", "mjs", "js", "cjs"].map((ext) => `${meta_1.FRAMEWORK_NAME}.config.${ext}`);
function routeFor(applicationId, target) {
    return target.scope === "global"
        ? discord_js_1.Routes.applicationCommands(applicationId)
        : discord_js_1.Routes.applicationGuildCommands(applicationId, target.guildId);
}
async function loadLocalPayloads(cwd, paths) {
    let files = [...(paths ?? [])];
    if (!files.length) {
        const found = DEFAULT_CONFIG_FILES.find((f) => (0, node_fs_1.existsSync)((0, node_path_1.resolve)(cwd, f)));
        if (!found) {
            throw new Error(`no files given and none of ${DEFAULT_CONFIG_FILES.join(", ")} found`);
        }
        files = [found];
    }
    const plugins = [];
    const apps = [];
    const reserved = [];
    for (const file of files) {
        const mod = await (0, validate_1.loadModule)(file, cwd);
        const loaded = (0, validate_1.pluginsFromModule)(mod);
        plugins.push(...loaded.plugins);
        apps.push(...loaded.app);
        reserved.push(...loaded.reservedCommands);
    }
    const merged = [...plugins];
    if (apps.length) {
        const combined = {
            name: apps.find((a) => a.name)?.name,
            commands: apps.flatMap((a) => a.commands ?? []),
            contextMenus: apps.flatMap((a) => a.contextMenus ?? []),
            components: apps.flatMap((a) => a.components ?? []),
        };
        const appPlugin = (0, app_1.buildAppPlugin)(combined, merged);
        if (appPlugin)
            merged.push(appPlugin);
    }
    const registry = new registry_1.PluginRegistry(merged, { reservedCommands: reserved });
    return [
        ...registry.allCommands().map((e) => (0, registration_1.buildCommand)(e.command).toJSON()),
        ...registry.allContextMenus().map((e) => (0, registration_1.buildContextMenu)(e.contextMenu).toJSON()),
    ];
}
function resolveRest(options) {
    if (options.rest)
        return options.rest;
    if (!options.token)
        throw new Error("missing Discord bot token (set DISCORD_TOKEN or pass --token)");
    return new discord_js_1.REST().setToken(options.token);
}
async function diffRemoteCommands(options) {
    try {
        const local = await loadLocalPayloads(options.cwd, options.paths);
        const rest = resolveRest(options);
        const raw = await rest.get(routeFor(options.applicationId, options.target));
        const remote = Array.isArray(raw) ? raw : [];
        const diff = (0, registration_1.diffCommands)(remote, local);
        return { ok: true, diff, count: local.length };
    }
    catch (error) {
        return { ok: false, diff: null, count: 0, error: error instanceof Error ? error.message : String(error) };
    }
}
async function deployCommands(options) {
    try {
        const local = await loadLocalPayloads(options.cwd, options.paths);
        const rest = resolveRest(options);
        const raw = await rest.get(routeFor(options.applicationId, options.target));
        const remote = Array.isArray(raw) ? raw : [];
        const diff = (0, registration_1.diffCommands)(remote, local);
        const unchanged = diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0;
        if (options.dryRun || (unchanged && !options.force)) {
            return { ok: true, registered: false, dryRun: Boolean(options.dryRun), count: local.length, diff };
        }
        const count = await (0, registration_1.registerCommands)(rest, options.applicationId, local, options.target);
        return { ok: true, registered: true, dryRun: false, count, diff };
    }
    catch (error) {
        return {
            ok: false,
            registered: false,
            dryRun: Boolean(options.dryRun),
            count: 0,
            diff: null,
            error: error instanceof Error ? error.message : String(error),
        };
    }
}
function formatDiffResult(result, scopeLabel) {
    if (!result.ok || !result.diff)
        return { text: `Error: ${result.error ?? "unknown error"}\n`, stream: "stderr" };
    const { added, changed, removed, unchanged } = result.diff;
    if (!added.length && !changed.length && !removed.length) {
        return { text: `In sync (${scopeLabel}): ${unchanged.length} command${unchanged.length === 1 ? "" : "s"} unchanged.\n`, stream: "stdout" };
    }
    const lines = [`Diff (${scopeLabel}):`];
    for (const name of added)
        lines.push(`  + ${name}`);
    for (const name of changed)
        lines.push(`  ~ ${name}`);
    for (const name of removed)
        lines.push(`  - ${name}`);
    lines.push(`Summary: ${added.length} added, ${changed.length} changed, ${removed.length} removed, ${unchanged.length} unchanged.`);
    return { text: `${lines.join("\n")}\n`, stream: "stdout" };
}
function formatDeployResult(result, scopeLabel) {
    if (!result.ok)
        return { text: `Error: ${result.error ?? "unknown error"}\n`, stream: "stderr" };
    if (result.dryRun) {
        const base = formatDiffResult({ ok: true, diff: result.diff, count: result.count }, scopeLabel).text;
        return { text: `${base}Dry run: no changes sent to Discord.\n`, stream: "stdout" };
    }
    if (!result.registered) {
        return { text: `Up to date (${scopeLabel}): ${result.count} command${result.count === 1 ? "" : "s"}, skipped registration.\n`, stream: "stdout" };
    }
    return { text: `Deployed ${result.count} command${result.count === 1 ? "" : "s"} (${scopeLabel}).\n`, stream: "stdout" };
}
