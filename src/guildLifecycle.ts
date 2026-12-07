import type { Client, Guild } from "discord.js";
import type { Framework } from "./runtime/framework";

export interface GuildLifecycleHooks {
  /** Called when the bot joins a new server (optional welcome / first-run checklist). */
  readonly onGuildJoin?: (guild: Guild) => Promise<void> | void;
  /** Called when the bot is removed from a server, after framework cache invalidation. */
  readonly onGuildLeave?: (guild: Guild) => Promise<void> | void;
  /** Invalidate cached plugin configs on guildDelete. Default true. */
  readonly invalidateCacheOnLeave?: boolean;
}

/**
 * Attach standard `guildCreate` and `guildDelete` lifecycle handlers to a Discord client.
 * Returns a detach function to remove both listeners.
 */
export function attachGuildLifecycle(client: Client, framework: Framework, hooks: GuildLifecycleHooks = {}): () => void {
  const invalidate = hooks.invalidateCacheOnLeave ?? true;

  const onCreate = (guild: Guild): void => {
    Promise.resolve()
      .then(() => hooks.onGuildJoin?.(guild))
      .catch((err: unknown) => framework.options.logger.error(`onGuildJoin failed for ${guild.id}:`, err));
  };

  const onDelete = (guild: Guild): void => {
    if (invalidate) {
      for (const p of framework.registry.plugins) {
        framework.config.invalidate(guild.id, p.name);
      }
    }
    Promise.resolve()
      .then(() => hooks.onGuildLeave?.(guild))
      .catch((err: unknown) => framework.options.logger.error(`onGuildLeave failed for ${guild.id}:`, err));
  };

  client.on("guildCreate", onCreate);
  client.on("guildDelete", onDelete);

  return () => {
    client.off("guildCreate", onCreate);
    client.off("guildDelete", onDelete);
  };
}
