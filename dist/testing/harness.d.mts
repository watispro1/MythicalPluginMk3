import { type Framework } from "../runtime/framework.mjs";
import type { FrameworkOptions } from "../runtime/options.mjs";
import type { ConfigSchema } from "../config/schema.mjs";
import type { FrameworkLogger } from "../types.mjs";
import { MockClient, type MockButtonInteraction, type MockCommandInteraction, type MockContextMenuInteraction, type MockInteractionOptions, type MockMessage, type MockModalInteraction, type MockSelectInteraction, type RecordedReply } from "./mocks.mjs";
import { type TestClock } from "./clock.mjs";
import { type CustomIdQuery, type PayloadSnapshots } from "./payloads.mjs";
/** One line a recording logger was given. */
export interface LogLine {
    readonly level: "debug" | "info" | "warn" | "error";
    readonly message: string;
    readonly args: readonly unknown[];
}
/** A logger that keeps every line, so tests can assert what was (or wasn't) logged. */
export declare function recordingLogger(): {
    readonly lines: LogLine[];
    readonly logger: FrameworkLogger;
};
/** What running one interaction through the harness produced. */
export interface InteractionResult<I = unknown> {
    /** Whether the framework owned it (false: not one of its commands or customIds). */
    readonly handled: boolean;
    readonly replies: readonly RecordedReply[];
    /** The text of the last reply, edit or follow-up, or null. */
    readonly lastReply: string | null;
    /** What the handler threw, if anything (the framework logs it and gives the cooldown back). */
    readonly error: unknown;
    readonly interaction: I;
}
export interface TestHarnessOptions<S extends ConfigSchema = ConfigSchema> extends Partial<FrameworkOptions<S>> {
    /** Run load() and ready() before returning. Default true. */
    readonly start?: boolean;
    /** Use this clock instead of a fresh one; framework `now` defaults to clock.now. */
    readonly clock?: TestClock;
}
/** Several interactions by the same member in the same place, e.g. command -> button -> modal. */
export interface TestSession {
    readonly last: InteractionResult | null;
    command(name: string, o?: MockInteractionOptions): Promise<InteractionResult<MockCommandInteraction>>;
    /** Send a text message, e.g. "!ping" or "!ban Ada spam". */
    message(content: string, o?: MockInteractionOptions): Promise<InteractionResult<MockMessage>>;
    userMenu(name: string, o?: MockInteractionOptions & {
        readonly targetId?: string;
    }): Promise<InteractionResult<MockContextMenuInteraction>>;
    messageMenu(name: string, o?: MockInteractionOptions & {
        readonly targetId?: string;
    }): Promise<InteractionResult<MockContextMenuInteraction>>;
    press(customId: string, o?: MockInteractionOptions): Promise<InteractionResult<MockButtonInteraction>>;
    select(customId: string, values: readonly string[], o?: MockInteractionOptions): Promise<InteractionResult<MockSelectInteraction>>;
    submitModal(customId: string, fields: Readonly<Record<string, string>>, o?: MockInteractionOptions): Promise<InteractionResult<MockModalInteraction>>;
    autocomplete(name: string, focused: string, o?: MockInteractionOptions): Promise<readonly unknown[]>;
    /** Press a button found in the previous result's reply (see customIdInReply). */
    pressFromReply(query?: CustomIdQuery, o?: MockInteractionOptions): Promise<InteractionResult<MockButtonInteraction>>;
}
export interface TestHarness {
    readonly framework: Framework;
    readonly client: MockClient;
    readonly store: FrameworkOptions["store"];
    readonly clock: TestClock;
    /** Every line logged by the framework and the plugins. */
    readonly logs: LogLine[];
    /** The clock's current time in milliseconds. */
    now(): number;
    /** Move the clock forward and run due timers; then wait for handlers to settle. */
    advance(ms: number): Promise<void>;
    command(name: string, o?: MockInteractionOptions): Promise<InteractionResult<MockCommandInteraction>>;
    /** Send a text message, e.g. "!ping" or "!ban Ada spam". */
    message(content: string, o?: MockInteractionOptions): Promise<InteractionResult<MockMessage>>;
    userMenu(name: string, o?: MockInteractionOptions & {
        readonly targetId?: string;
    }): Promise<InteractionResult<MockContextMenuInteraction>>;
    messageMenu(name: string, o?: MockInteractionOptions & {
        readonly targetId?: string;
    }): Promise<InteractionResult<MockContextMenuInteraction>>;
    /** Press a button; `customId` usually comes from framework.customId(plugin, handler, ...args). */
    press(customId: string, o?: MockInteractionOptions): Promise<InteractionResult<MockButtonInteraction>>;
    select(customId: string, values: readonly string[], o?: MockInteractionOptions): Promise<InteractionResult<MockSelectInteraction>>;
    submitModal(customId: string, fields: Readonly<Record<string, string>>, o?: MockInteractionOptions): Promise<InteractionResult<MockModalInteraction>>;
    autocomplete(name: string, focused: string, o?: MockInteractionOptions): Promise<readonly unknown[]>;
    /** Emit a client event and wait until every plugin handler for it has finished. */
    emit<K extends keyof import("discord.js").ClientEvents>(event: K, ...args: import("discord.js").ClientEvents[K]): Promise<void>;
    /** A session whose interactions share these defaults. Per-call options win. */
    session(defaults?: MockInteractionOptions): TestSession;
    /** Stable copies of the command and context-menu registration payloads. */
    payloads(): PayloadSnapshots;
    /** Unload the framework and drop all listeners. */
    dispose(): Promise<void>;
}
export declare function createTestHarness<S extends ConfigSchema = ConfigSchema>(options: TestHarnessOptions<S>): Promise<TestHarness>;
