import type { Client, Guild } from "discord.js";
import type { Framework } from "./runtime/framework";

export interface GuildLifecycleHooks {
  /** Called when the bot joins a new server (optional welcome / first-run checklist). */
  readonly onGuildJoin?: (guild: Guild) => Promise<void> | void;
  /** Called when the bot is removed from a server, after framework cache invalidation (and the purge, when on). */
  readonly onGuildLeave?: (guild: Guild) => Promise<void> | void;
  /** Invalidate cached plugin configs, permission overrides and plugin switches on guildDelete. Default true. */
  readonly invalidateCacheOnLeave?: boolean;
  /**
   * Delete everything the guild stored (every plugin's config, permission
   * overrides and switches) when the bot is removed. Default false, because
   * a server that re-adds the bot then starts from the defaults.
   */
  readonly purgeOnLeave?: boolean;
}

/**
 * Attach standard `guildCreate` and `guildDelete` lifecycle handlers to a Discord client.
 * Returns a detach function to remove both listeners.
 *
 * discord.js emits `guildUnavailable`, not `guildDelete`, during a Discord
 * outage, so these hooks only run when the bot really left.
 */
export function attachGuildLifecycle(client: Client, framework: Framework, hooks: GuildLifecycleHooks = {}): () => void {
  const invalidate = hooks.invalidateCacheOnLeave ?? true;
  const log = framework.options.logger;

  const onCreate = (guild: Guild): void => {
    Promise.resolve()
      .then(() => hooks.onGuildJoin?.(guild))
      .catch((err: unknown) => log.error(`onGuildJoin failed for ${guild.id}:`, err));
  };

  const onDelete = (guild: Guild): void => {
    // Every key of the guild, including _permissions and _plugins, not only plugin config.
    if (invalidate) framework.config.invalidate(guild.id);
    Promise.resolve()
      .then(async () => {
        if (hooks.purgeOnLeave) {
          try {
            await framework.config.reset(guild.id);
          } catch (err) {
            log.error(`Could not delete stored data for guild ${guild.id}:`, err);
          }
        }
        await hooks.onGuildLeave?.(guild);
      })
      .catch((err: unknown) => log.error(`onGuildLeave failed for ${guild.id}:`, err));
  };

  client.on("guildCreate", onCreate);
  client.on("guildDelete", onDelete);

  let attached = true;
  return () => {
    if (!attached) return;
    attached = false;
    client.off("guildCreate", onCreate);
    client.off("guildDelete", onDelete);
  };
}
