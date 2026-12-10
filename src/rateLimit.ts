/** Soft concurrency limiter for expensive commands or background operations. */
export interface ConcurrencyLimiter {
  run<T>(fn: () => Promise<T>): Promise<T>;
  readonly active: number;
  readonly max: number;
  /** Calls waiting for a free slot. */
  readonly pending: number;
}

function positiveWhole(name: string, value: unknown): number {
  if (typeof value !== "number" || Number.isNaN(value)) throw new TypeError(`${name} must be a number`);
  return Math.max(1, Math.floor(value));
}

/**
 * Runs at most `maxConcurrent` calls at once; the rest wait in order. Values
 * below 1 are raised to 1; a non-number throws (NaN used to block every call).
 */
export function createConcurrencyLimiter(maxConcurrent: number): ConcurrencyLimiter {
  const max = maxConcurrent === Infinity ? Infinity : positiveWhole("maxConcurrent", maxConcurrent);
  let active = 0;
  const queue: Array<() => void> = [];

  const acquire = (): Promise<void> => {
    if (active < max) {
      active++;
      return Promise.resolve();
    }
    return new Promise((resolve) => queue.push(() => { active++; resolve(); }));
  };

  const release = (): void => {
    active = Math.max(0, active - 1);
    const next = queue.shift();
    if (next) next();
  };

  return {
    get active() { return active; },
    get max() { return max; },
    get pending() { return queue.length; },
    async run<T>(fn: () => Promise<T>): Promise<T> {
      if (typeof fn !== "function") throw new TypeError("run() needs a function");
      await acquire();
      try {
        return await fn();
      } finally {
        release();
      }
    },
  };
}

/** Simple token-bucket rate limiter for external API calls. */
export interface TokenBucket {
  /** Take `tokens` (default 1) if they are there. A count that is not a positive number throws. */
  take(tokens?: number): boolean;
  available(): number;
  /** Milliseconds until `tokens` (default 1) can be taken: 0 when they can now, Infinity when they never can. */
  msUntil(tokens?: number): number;
}

export function createTokenBucket(options: { readonly capacity: number; readonly refillPerSecond: number; readonly now?: () => number }): TokenBucket {
  if (typeof options.capacity !== "number" || !Number.isFinite(options.capacity)) throw new TypeError("capacity must be a finite number");
  const capacity = Math.max(1, options.capacity);
  if (typeof options.refillPerSecond !== "number" || Number.isNaN(options.refillPerSecond)) throw new TypeError("refillPerSecond must be a number");
  const refillPerMs = Math.max(0, options.refillPerSecond) / 1000;
  const now = options.now ?? (() => Date.now());
  let tokens = capacity;
  let last = now();

  const refill = (): void => {
    const t = now();
    const elapsed = Math.max(0, t - last);
    if (elapsed > 0) {
      tokens = Math.min(capacity, tokens + elapsed * refillPerMs);
      last = t;
    }
  };

  const count = (n: unknown): number => {
    if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) throw new TypeError("tokens must be a positive number");
    return n;
  };

  return {
    available(): number {
      refill();
      return Math.floor(tokens);
    },
    take(n = 1): boolean {
      const want = count(n);
      refill();
      if (tokens < want) return false;
      tokens -= want;
      return true;
    },
    msUntil(n = 1): number {
      const want = count(n);
      refill();
      if (tokens >= want) return 0;
      if (want > capacity || refillPerMs === 0) return Infinity;
      return Math.ceil((want - tokens) / refillPerMs);
    },
  };
}
