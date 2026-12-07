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
export declare function attachGuildLifecycle(client: Client, framework: Framework, hooks?: GuildLifecycleHooks): () => void;
