"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.assertStoreKey = assertStoreKey;
const GUILD_ID = /^\d{17,20}$/;
const PLUGIN_KEY = /^[a-z0-9_-]{1,64}$/;
/** Rejects ids that could not have come from Discord or a plugin definition before they reach a database query. */
function assertStoreKey(guildId, plugin) {
    if (typeof guildId !== "string" || !GUILD_ID.test(guildId))
        throw new TypeError(`Invalid guild id: ${String(guildId)}`);
    if (plugin !== undefined && (typeof plugin !== "string" || !PLUGIN_KEY.test(plugin))) {
        throw new TypeError(`Invalid plugin key: ${String(plugin)}`);
    }
}
