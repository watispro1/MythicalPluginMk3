import type { Client } from "discord.js";
export interface ShardStatus {
    readonly sharded: boolean;
    readonly shardIds: readonly number[];
    readonly count: number;
    readonly primary: boolean;
}
/**
 * Read lightweight sharding metadata from a discord.js Client without assuming
 * a specific shard manager.
 */
export declare function shardInfo(client: Pick<Client, "shard">): ShardStatus;
/** True on standalone bots or the process hosting shard 0. */
export declare function isPrimaryShard(client: Pick<Client, "shard">): boolean;
