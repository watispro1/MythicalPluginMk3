/**
 * Test helpers for plugin authors, from the "/testing" subpath: a mock
 * client, mock interactions that record every reply, and a harness that runs
 * a plugin through a real Framework without Discord.
 *
 * ```ts
 * import { createTestHarness } from "<package>/testing";
 * const h = await createTestHarness({ plugins: [greet] });
 * const res = await h.command("hello", { options: { name: "Ada" } });
 * assert.equal(res.lastReply, "Hello, Ada!");
 * await h.dispose();
 * ```
 *
 * Only the fields the framework and typical handlers read are mocked; cast
 * through `unknown` if a handler needs more of discord.js.
 */
import { EventEmitter } from "node:events";
import { type AutocompleteInteraction, type ButtonInteraction, type ChatInputCommandInteraction, type Client, type ClientEvents, type ContextMenuCommandInteraction, type ModalSubmitInteraction, type StringSelectMenuInteraction } from "discord.js";
import { type Framework } from "./runtime/framework.mjs";
import type { FrameworkOptions } from "./runtime/options.mjs";
import type { ContextMenuKind, FrameworkLogger } from "./types.mjs";
/** Made-up but well-formed ids the mocks use by default. */
export declare const TEST_IDS: Readonly<{
    guild: "100000000000000001";
    user: "200000000000000002";
    otherUser: "200000000000000003";
    channel: "300000000000000004";
    role: "400000000000000005";
    bot: "500000000000000006";
}>;
/** One answer the code under test gave an interaction. */
export interface RecordedReply {
    readonly kind: "reply" | "followUp" | "editReply" | "deferReply" | "deferUpdate" | "update" | "showModal" | "respond";
    /** The text content, or null (deferrals, embeds only, modals). */
    readonly content: string | null;
    readonly ephemeral: boolean;
    /** What was passed, as given. */
    readonly payload: unknown;
}
export interface MockInteractionOptions {
    readonly userId?: string;
    /** null for a DM. */
    readonly guildId?: string | null;
    readonly channelId?: string | null;
    /** The member's guild-wide permission bits, e.g. PermissionFlagsBits.ManageGuild. */
    readonly permissions?: bigint;
    /** The bot's permission bits in this guild/channel, for testing botPermissions. */
    readonly appPermissions?: bigint;
    readonly roleIds?: readonly string[];
    /** Who owns the guild (default: somebody else). */
    readonly guildOwnerId?: string;
    /** Slash command options by name, read with interaction.options.getString("name") and friends. */
    readonly options?: Readonly<Record<string, string | number | boolean | null>>;
    readonly subcommand?: string | null;
    readonly subcommandGroup?: string | null;
    /** Make every reply call reject, like an expired interaction token. */
    readonly failReplies?: boolean;
}
/** What every mock interaction carries besides the discord.js fields. */
export interface MockState {
    readonly replies: RecordedReply[];
    replied: boolean;
    deferred: boolean;
    ephemeral: boolean | null;
}
export type MockCommandInteraction = ChatInputCommandInteraction & MockState;
export type MockContextMenuInteraction = ContextMenuCommandInteraction & MockState;
export type MockButtonInteraction = ButtonInteraction & MockState;
export type MockSelectInteraction = StringSelectMenuInteraction & MockState;
export type MockModalInteraction = ModalSubmitInteraction & MockState;
export type MockAutocompleteInteraction = AutocompleteInteraction & MockState & {
    readonly choices: unknown[][];
};
/** A slash command interaction. Accepts "ping", "tags add", or "config channel set". */
export declare function mockCommand(commandName: string, o?: MockInteractionOptions): MockCommandInteraction;
/** A user or message context menu interaction. */
export declare function mockContextMenu(kind: ContextMenuKind, commandName: string, o?: MockInteractionOptions & {
    readonly targetId?: string;
}): MockContextMenuInteraction;
/** A button press on a customId. */
export declare function mockButton(customId: string, o?: MockInteractionOptions): MockButtonInteraction;
/** A string select menu choice. */
export declare function mockSelect(customId: string, values: readonly string[], o?: MockInteractionOptions): MockSelectInteraction;
/** A modal submission; `fields` are the text inputs by customId. */
export declare function mockModal(customId: string, fields: Readonly<Record<string, string>>, o?: MockInteractionOptions): MockModalInteraction;
/** An autocomplete request; `focused` is what the member typed. Every respond() is kept in `choices`. */
export declare function mockAutocomplete(commandName: string, focused: string, o?: MockInteractionOptions & {
    readonly focusedName?: string;
}): MockAutocompleteInteraction;
/** A stand-in for a discord.js Client: an EventEmitter with a bot user. */
export declare class MockClient extends EventEmitter {
    readonly user: {
        id: "500000000000000006";
        username: string;
        tag: string;
        bot: boolean;
    };
    readonly application: {
        id: "500000000000000006";
    };
    isReady(): boolean;
    /** This mock typed as a discord.js Client, for code that wants one. */
    asClient(): Client<true>;
}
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
export interface TestHarnessOptions extends Partial<Omit<FrameworkOptions, "plugins">> {
    readonly plugins: FrameworkOptions["plugins"];
    /** Run load() and ready() before returning. Default true. */
    readonly start?: boolean;
}
export interface TestHarness {
    readonly framework: Framework;
    readonly client: MockClient;
    readonly store: FrameworkOptions["store"];
    /** Every line logged by the framework and the plugins. */
    readonly logs: LogLine[];
    command(name: string, o?: MockInteractionOptions): Promise<InteractionResult<MockCommandInteraction>>;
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
    emit<K extends keyof ClientEvents>(event: K, ...args: ClientEvents[K]): Promise<void>;
    /** Unload the framework and drop all listeners. */
    dispose(): Promise<void>;
}
/**
 * A Framework with a MemoryConfigStore, a MockClient and a recording logger,
 * attached and (unless `start: false`) loaded and ready. Any framework option
 * can be passed, so tests can set Premium hooks, owners or messages.
 */
export declare function createTestHarness(options: TestHarnessOptions): Promise<TestHarness>;
