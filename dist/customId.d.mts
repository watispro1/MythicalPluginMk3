/** Discord's limit for a component customId. */
export declare const CUSTOM_ID_MAX = 100;
export interface ParsedCustomId {
    readonly plugin: string;
    readonly handler: string;
    readonly version: number;
    readonly args: readonly string[];
}
export declare function isValidPrefix(prefix: string): boolean;
export declare function encodeCustomId(prefix: string, plugin: string, handler: string, version: number, args?: readonly string[]): string;
/** The parts of a framework customId, or null when it isn't one (wrong prefix or malformed). */
export declare function parseCustomId(prefix: string, customId: string): ParsedCustomId | null;
