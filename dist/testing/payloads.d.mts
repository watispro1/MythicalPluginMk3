/** Payload snapshots and reply inspection helpers for the test harness. */
import type { RecordedReply } from "./mocks.mjs";
/** A reply, an interaction result, or a list of replies. */
export interface ReplySource {
    readonly replies?: readonly RecordedReply[];
}
export interface CustomIdQuery {
    /** Match a component whose label is exactly this text. */
    readonly label?: string;
    /** Pick the nth matching component (0-based, default 0). */
    readonly index?: number;
}
/**
 * The customId of a button or select menu in a reply, e.g. after a command
 * answered with confirmButtons(). Searches the replies in order, then every
 * component in each reply. Throws a clear error when nothing matches.
 */
export declare function customIdInReply(source: ReplySource | RecordedReply, query?: CustomIdQuery): string;
/**
 * A stable, JSON-safe copy of registration payloads: object keys sorted, and
 * the list sorted by command type and name. Two equal command sets always give
 * the same value, so tests can compare snapshots directly.
 */
export declare function snapshotPayloads(payloads: readonly unknown[]): unknown[];
export interface PayloadSnapshots {
    readonly commands: readonly unknown[];
    readonly contextMenus: readonly unknown[];
}
