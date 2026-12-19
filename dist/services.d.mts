declare const SERVICE_KEY: unique symbol;
export interface ServiceKey<T> {
    readonly [SERVICE_KEY]: true;
    readonly plugin: string;
    /** Type brand only; never set at runtime. */
    readonly __type?: T;
}
export declare function defineServiceKey<T>(plugin: string): ServiceKey<T>;
export declare function isServiceKey(value: unknown): value is ServiceKey<unknown>;
export declare function servicePluginName(key: ServiceKey<unknown> | string): string;
export {};
