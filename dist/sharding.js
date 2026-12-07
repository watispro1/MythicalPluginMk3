"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.shardInfo = shardInfo;
exports.isPrimaryShard = isPrimaryShard;
/**
 * Read lightweight sharding metadata from a discord.js Client without assuming
 * a specific shard manager.
 */
function shardInfo(client) {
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
function isPrimaryShard(client) {
    return shardInfo(client).primary;
}
