"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.attachGuildLifecycle = attachGuildLifecycle;
/**
 * Attach standard `guildCreate` and `guildDelete` lifecycle handlers to a Discord client.
 * Returns a detach function to remove both listeners.
 *
 * discord.js emits `guildUnavailable`, not `guildDelete`, during a Discord
 * outage, so these hooks only run when the bot really left.
 */
function attachGuildLifecycle(client, framework, hooks = {}) {
    const invalidate = hooks.invalidateCacheOnLeave ?? true;
    const log = framework.options.logger;
    const onCreate = (guild) => {
        Promise.resolve()
            .then(() => hooks.onGuildJoin?.(guild))
            .catch((err) => log.error(`onGuildJoin failed for ${guild.id}:`, err));
    };
    const onDelete = (guild) => {
        // Every key of the guild, including _permissions and _plugins, not only plugin config.
        if (invalidate)
            framework.config.invalidate(guild.id);
        Promise.resolve()
            .then(async () => {
            if (hooks.purgeOnLeave) {
                try {
                    await framework.config.reset(guild.id);
                }
                catch (err) {
                    log.error(`Could not delete stored data for guild ${guild.id}:`, err);
                }
            }
            await hooks.onGuildLeave?.(guild);
        })
            .catch((err) => log.error(`onGuildLeave failed for ${guild.id}:`, err));
    };
    client.on("guildCreate", onCreate);
    client.on("guildDelete", onDelete);
    let attached = true;
    return () => {
        if (!attached)
            return;
        attached = false;
        client.off("guildCreate", onCreate);
        client.off("guildDelete", onDelete);
    };
}
