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
export function shardInfo(client: Pick<Client, "shard">): ShardStatus {
  const shard = client.shard;
  if (!shard) {
    return { sharded: false, shardIds: [0], count: 1, primary: true };
  }
  const shardIds = Array.isArray(shard.ids) ? [...shard.ids] : [0];
  return {
    sharded: true,
    shardIds,
    count: shard.count || shardIds.length || 1,
    primary: shardIds.includes(0),
  };
}

/** True on standalone bots or the process hosting shard 0. */
export function isPrimaryShard(client: Pick<Client, "shard">): boolean {
  return shardInfo(client).primary;
}
