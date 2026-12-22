// ES module entry: re-exports the CommonJS build so both share one instance.
import cjs from "./scheduler.js";

export const {
  MAX_TIMER_DELAY_MS,
  Scheduler,
  createConcurrencyLimiter,
  createScheduler,
  createTokenBucket,
} = cjs;
