declare const EVENT_KEY: unique symbol;
export interface EventKey<T = void> {
    readonly [EVENT_KEY]: true;
    readonly name: string;
    /** Type brand only; never set at runtime. */
    readonly __type?: T;
}
export declare function defineEventKey<T = void>(name: string): EventKey<T>;
export declare function isEventKey(value: unknown): value is EventKey<unknown>;
export declare function eventKeyName(key: EventKey<unknown> | string): string;
export type PluginEventHandler<T = unknown> = (payload: T) => Promise<void> | void;
export declare class PluginEventBus {
    private readonly subs;
    on(event: string, handler: PluginEventHandler<unknown>, options?: {
        readonly plugin?: string | null;
        readonly onError?: (error: unknown) => void;
    }): () => void;
    emit(event: string, payload: unknown, isActive: (plugin: string) => boolean): Promise<number>;
    removePlugin(plugin: string): void;
}
export {};
