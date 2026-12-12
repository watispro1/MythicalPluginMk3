/** Soft concurrency limiter for expensive commands or background operations. */
export interface ConcurrencyLimiter {
    run<T>(fn: () => Promise<T>): Promise<T>;
    readonly active: number;
    readonly max: number;
    /** Calls waiting for a free slot. */
    readonly pending: number;
}
/**
 * Runs at most `maxConcurrent` calls at once; the rest wait in order. Values
 * below 1 are raised to 1; a non-number throws (NaN used to block every call).
 */
export declare function createConcurrencyLimiter(maxConcurrent: number): ConcurrencyLimiter;
/** Simple token-bucket rate limiter for external API calls. */
export interface TokenBucket {
    /** Take `tokens` (default 1) if they are there. A count that is not a positive number throws. */
    take(tokens?: number): boolean;
    available(): number;
    /** Milliseconds until `tokens` (default 1) can be taken: 0 when they can now, Infinity when they never can. */
    msUntil(tokens?: number): number;
}
export declare function createTokenBucket(options: {
    readonly capacity: number;
    readonly refillPerSecond: number;
    readonly now?: () => number;
}): TokenBucket;
