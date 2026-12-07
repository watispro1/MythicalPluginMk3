/** Soft concurrency limiter for expensive commands or background operations. */
export interface ConcurrencyLimiter {
  run<T>(fn: () => Promise<T>): Promise<T>;
  readonly active: number;
  readonly max: number;
}

export function createConcurrencyLimiter(maxConcurrent: number): ConcurrencyLimiter {
  const max = Math.max(1, Math.floor(maxConcurrent));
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
    async run<T>(fn: () => Promise<T>): Promise<T> {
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
  take(tokens?: number): boolean;
  available(): number;
}

export function createTokenBucket(options: { readonly capacity: number; readonly refillPerSecond: number; readonly now?: () => number }): TokenBucket {
  const capacity = Math.max(1, options.capacity);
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

  return {
    available(): number {
      refill();
      return Math.floor(tokens);
    },
    take(count = 1): boolean {
      refill();
      if (tokens < count) return false;
      tokens -= count;
      return true;
    },
  };
}
