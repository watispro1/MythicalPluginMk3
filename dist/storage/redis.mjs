// ES module entry: re-exports the CommonJS build so both share one instance.
import cjs from "./redis.js";

export const {
  RedisConfigStore,
  RedisCooldownStore,
} = cjs;
