/** Mock discord.js interactions and a mock client for tests. No Discord connection is made. */
import { EventEmitter } from "node:events";
import { type AutocompleteInteraction, type ButtonInteraction, type ChatInputCommandInteraction, type Client, type ContextMenuCommandInteraction, type Message, type ModalSubmitInteraction, type StringSelectMenuInteraction } from "discord.js";
import type { ContextMenuKind } from "../types.mjs";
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
    readonly kind: "reply" | "followUp" | "editReply" | "deferReply" | "deferUpdate" | "update" | "showModal" | "respond" | "send";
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
export type MockMessage = Message & MockState & {
    readonly content: string;
    readonly author: {
        readonly id: string;
        readonly username: string;
        readonly bot: boolean;
    };
    readonly channel: {
        readonly id: string;
        send(payload: unknown): Promise<unknown>;
    };
};
/** A text message from a member. `reply()` answers it and channel sends are recorded too. */
export declare function mockMessage(content: string, o?: MockInteractionOptions): MockMessage;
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
