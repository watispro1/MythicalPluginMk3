"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.exportGuildData = exportGuildData;
const meta_1 = require("../meta");
const permissions_1 = require("../permissions");
const types_1 = require("../storage/types");
const pluginState_1 = require("./pluginState");
/**
 * Collect a guild's stored data: every registered plugin's config, its
 * permission overrides and its plugin switches. For data requests from server
 * owners and for backups before a purge. Throws for an id that isn't a Discord id.
 */
async function exportGuildData(runtime, guildId, now = Date.now) {
    (0, types_1.assertStoreKey)(guildId);
    const plugins = {};
    const names = runtime.registry.plugins.map((p) => p.name);
    const loaded = await Promise.all(names.map((name) => runtime.config.stored(guildId, name)));
    names.forEach((name, i) => {
        const stored = loaded[i];
        if (stored)
            plugins[name] = stored;
    });
    const [permissions, pluginSwitches] = await Promise.all([
        runtime.config.stored(guildId, permissions_1.PERMISSIONS_STORE_KEY),
        runtime.config.stored(guildId, pluginState_1.PLUGINS_STORE_KEY),
    ]);
    return {
        guildId,
        exportedAt: new Date(now()).toISOString(),
        framework: { name: meta_1.FRAMEWORK_NAME, version: meta_1.FRAMEWORK_VERSION },
        plugins,
        permissions,
        pluginSwitches,
    };
}
