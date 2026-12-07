"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.attachGuildLifecycle = attachGuildLifecycle;
/**
 * Attach standard `guildCreate` and `guildDelete` lifecycle handlers to a Discord client.
 * Returns a detach function to remove both listeners.
 */
function attachGuildLifecycle(client, framework, hooks = {}) {
    const invalidate = hooks.invalidateCacheOnLeave ?? true;
    const onCreate = (guild) => {
        Promise.resolve()
            .then(() => hooks.onGuildJoin?.(guild))
            .catch((err) => framework.options.logger.error(`onGuildJoin failed for ${guild.id}:`, err));
    };
    const onDelete = (guild) => {
        if (invalidate) {
            for (const p of framework.registry.plugins) {
                framework.config.invalidate(guild.id, p.name);
            }
        }
        Promise.resolve()
            .then(() => hooks.onGuildLeave?.(guild))
            .catch((err) => framework.options.logger.error(`onGuildLeave failed for ${guild.id}:`, err));
    };
    client.on("guildCreate", onCreate);
    client.on("guildDelete", onDelete);
    return () => {
        client.off("guildCreate", onCreate);
        client.off("guildDelete", onDelete);
    };
}
