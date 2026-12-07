/** Soft concurrency limiter for expensive commands or background operations. */
export interface ConcurrencyLimiter {
    run<T>(fn: () => Promise<T>): Promise<T>;
    readonly active: number;
    readonly max: number;
}
export declare function createConcurrencyLimiter(maxConcurrent: number): ConcurrencyLimiter;
/** Simple token-bucket rate limiter for external API calls. */
export interface TokenBucket {
    take(tokens?: number): boolean;
    available(): number;
}
export declare function createTokenBucket(options: {
    readonly capacity: number;
    readonly refillPerSecond: number;
    readonly now?: () => number;
}): TokenBucket;
