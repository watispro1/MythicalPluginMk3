/** Mock discord.js interactions and a mock client for tests. No Discord connection is made. */
import { EventEmitter } from "node:events";
import {
  ApplicationCommandType,
  type AutocompleteInteraction,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type ContextMenuCommandInteraction,
  type Message,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import type { ContextMenuKind } from "../types";

/** Made-up but well-formed ids the mocks use by default. */
export const TEST_IDS = Object.freeze({
  guild: "100000000000000001",
  user: "200000000000000002",
  otherUser: "200000000000000003",
  channel: "300000000000000004",
  role: "400000000000000005",
  bot: "500000000000000006",
});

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

const EPHEMERAL = 64;

function contentOf(payload: unknown): string | null {
  if (typeof payload === "string") return payload;
  const content = (payload as { content?: unknown } | null)?.content;
  return typeof content === "string" ? content : null;
}

function isEphemeral(payload: unknown): boolean {
  const p = payload as { flags?: unknown; ephemeral?: unknown } | null;
  if (!p || typeof p !== "object") return false;
  const flags = p.flags;
  return p.ephemeral === true || (typeof flags === "number" && (flags & EPHEMERAL) !== 0) || (Array.isArray(flags) && flags.includes(EPHEMERAL));
}

function base(kind: string, o: MockInteractionOptions): MockState & Record<string, unknown> {
  const guildId = o.guildId === undefined ? TEST_IDS.guild : o.guildId;
  const values = o.options ?? {};
  const state: MockState & Record<string, unknown> = {
    replies: [] as RecordedReply[],
    replied: false,
    deferred: false,
    ephemeral: null,
    id: "900000000000000009",
    type: kind,
    user: { id: o.userId ?? TEST_IDS.user, username: "tester", bot: false },
    guildId,
    channelId: o.channelId === undefined ? TEST_IDS.channel : o.channelId,
    memberPermissions: guildId ? { bitfield: o.permissions ?? 0n, has: (bit: bigint) => ((o.permissions ?? 0n) & bit) === bit } : null,
    appPermissions: o.appPermissions !== undefined ? { bitfield: o.appPermissions, has: (bit: bigint) => (o.appPermissions! & bit) === bit } : undefined,
    member: guildId ? { roles: [...(o.roleIds ?? [])] } : null,
    guild: guildId ? { id: guildId, ownerId: o.guildOwnerId ?? "999999999999999999" } : null,
    inGuild: () => guildId !== null,
    isRepliable: () => true,
    options: {
      getSubcommand: (required?: boolean) => {
        if (o.subcommand == null && required !== false) throw new TypeError("No subcommand was given to the mock");
        return o.subcommand ?? null;
      },
      getSubcommandGroup: () => o.subcommandGroup ?? null,
      get: (name: string) => (name in values ? { name, value: values[name] } : null),
      getString: (name: string) => (typeof values[name] === "string" ? values[name] : null),
      getInteger: (name: string) => (typeof values[name] === "number" && Number.isInteger(values[name]) ? values[name] : null),
      getNumber: (name: string) => (typeof values[name] === "number" ? values[name] : null),
      getBoolean: (name: string) => (typeof values[name] === "boolean" ? values[name] : null),
    },
  };
  const record = (k: RecordedReply["kind"], payload: unknown, after?: () => void): Promise<unknown> => {
    if (o.failReplies) return Promise.reject(new Error("Unknown interaction"));
    state.replies.push({ kind: k, content: contentOf(payload), ephemeral: isEphemeral(payload), payload });
    after?.();
    return Promise.resolve({ id: "800000000000000008" });
  };
  Object.assign(state, {
    reply: (p: unknown) => record("reply", p, () => { state.replied = true; state.ephemeral = isEphemeral(p); }),
    deferReply: (p: unknown) => record("deferReply", p, () => { state.deferred = true; state.ephemeral = isEphemeral(p); }),
    editReply: (p: unknown) => record("editReply", p, () => { state.replied = true; }),
    followUp: (p: unknown) => record("followUp", p),
    update: (p: unknown) => record("update", p, () => { state.replied = true; }),
    deferUpdate: (p: unknown) => record("deferUpdate", p, () => { state.deferred = true; }),
    showModal: (p: unknown) => record("showModal", p, () => { state.replied = true; }),
  });
  return state;
}

export type MockCommandInteraction = ChatInputCommandInteraction & MockState;
export type MockContextMenuInteraction = ContextMenuCommandInteraction & MockState;
export type MockButtonInteraction = ButtonInteraction & MockState;
export type MockSelectInteraction = StringSelectMenuInteraction & MockState;
export type MockModalInteraction = ModalSubmitInteraction & MockState;
export type MockAutocompleteInteraction = AutocompleteInteraction & MockState & { readonly choices: unknown[][] };

const guards = (kind: "command" | "userMenu" | "messageMenu" | "button" | "select" | "modal" | "autocomplete") => ({
  isChatInputCommand: () => kind === "command",
  isContextMenuCommand: () => kind === "userMenu" || kind === "messageMenu",
  isUserContextMenuCommand: () => kind === "userMenu",
  isMessageContextMenuCommand: () => kind === "messageMenu",
  isAutocomplete: () => kind === "autocomplete",
  isButton: () => kind === "button",
  isAnySelectMenu: () => kind === "select",
  isStringSelectMenu: () => kind === "select",
  isModalSubmit: () => kind === "modal",
});

/** A slash command interaction. Accepts "ping", "tags add", or "config channel set". */
export function mockCommand(commandName: string, o: MockInteractionOptions = {}): MockCommandInteraction {
  const parts = commandName.trim().split(/\s+/);
  const name = parts[0] ?? commandName;
  const parsed: MockInteractionOptions =
    parts.length === 3 && o.subcommandGroup === undefined && o.subcommand === undefined
      ? { ...o, subcommandGroup: parts[1], subcommand: parts[2] }
      : parts.length === 2 && o.subcommand === undefined
        ? { ...o, subcommand: parts[1] }
        : o;
  return Object.assign(base("command", parsed), guards("command"), { commandName: name }) as unknown as MockCommandInteraction;
}

/** A user or message context menu interaction. */
export function mockContextMenu(
  kind: ContextMenuKind,
  commandName: string,
  o: MockInteractionOptions & { readonly targetId?: string } = {},
): MockContextMenuInteraction {
  const targetId = o.targetId ?? (kind === "user" ? TEST_IDS.otherUser : "700000000000000007");
  const commandType = kind === "user" ? ApplicationCommandType.User : ApplicationCommandType.Message;
  return Object.assign(base("contextMenu", o), guards(kind === "user" ? "userMenu" : "messageMenu"), {
    commandName,
    commandType,
    targetId,
    targetUser: kind === "user" ? { id: targetId, username: "target", bot: false } : undefined,
    targetMessage: kind === "message" ? { id: targetId, content: "target message" } : undefined,
  }) as unknown as MockContextMenuInteraction;
}

/** A button press on a customId. */
export function mockButton(customId: string, o: MockInteractionOptions = {}): MockButtonInteraction {
  return Object.assign(base("button", o), guards("button"), { customId, message: { id: "700000000000000007" } }) as unknown as MockButtonInteraction;
}

/** A string select menu choice. */
export function mockSelect(customId: string, values: readonly string[], o: MockInteractionOptions = {}): MockSelectInteraction {
  return Object.assign(base("select", o), guards("select"), { customId, values: [...values] }) as unknown as MockSelectInteraction;
}

/** A modal submission; `fields` are the text inputs by customId. */
export function mockModal(customId: string, fields: Readonly<Record<string, string>>, o: MockInteractionOptions = {}): MockModalInteraction {
  const getTextInputValue = (id: string): string => {
    if (!(id in fields)) throw new TypeError(`The mock modal has no field "${id}"`);
    return fields[id]!;
  };
  return Object.assign(base("modal", o), guards("modal"), { customId, fields: { getTextInputValue, getField: (id: string) => ({ customId: id, value: getTextInputValue(id) }) } }) as unknown as MockModalInteraction;
}

/** An autocomplete request; `focused` is what the member typed. Every respond() is kept in `choices`. */
export function mockAutocomplete(commandName: string, focused: string, o: MockInteractionOptions & { readonly focusedName?: string } = {}): MockAutocompleteInteraction {
  const state = base("autocomplete", o);
  const choices: unknown[][] = [];
  const opts = state.options as Record<string, unknown>;
  opts.getFocused = (full?: boolean) => (full ? { name: o.focusedName ?? "query", value: focused } : focused);
  return Object.assign(state, guards("autocomplete"), {
    commandName,
    choices,
    respond: (list: unknown[]) => {
      choices.push(list);
      state.replies.push({ kind: "respond", content: null, ephemeral: false, payload: list });
      return Promise.resolve();
    },
  }) as unknown as MockAutocompleteInteraction;
}

export type MockMessage = Message & MockState & {
  readonly content: string;
  readonly author: { readonly id: string; readonly username: string; readonly bot: boolean };
  readonly channel: { readonly id: string; send(payload: unknown): Promise<unknown> };
};

/** A text message from a member. `reply()` answers it and channel sends are recorded too. */
export function mockMessage(content: string, o: MockInteractionOptions = {}): MockMessage {
  const guildId = o.guildId === undefined ? TEST_IDS.guild : o.guildId;
  const channelId = o.channelId === undefined ? TEST_IDS.channel : o.channelId;
  const state: MockState & Record<string, unknown> = {
    replies: [] as RecordedReply[],
    replied: false,
    deferred: false,
    ephemeral: null,
    id: "700000000000000007",
    content,
    author: { id: o.userId ?? TEST_IDS.user, username: "tester", bot: false },
    guildId,
    channelId,
    member:
      guildId === null
        ? null
        : { permissions: { bitfield: o.permissions ?? 0n }, roles: [...(o.roleIds ?? [])] },
    guild:
      guildId === null
        ? null
        : {
            id: guildId,
            ownerId: o.guildOwnerId ?? "999999999999999999",
            members: { me: o.appPermissions !== undefined ? { permissions: { bitfield: o.appPermissions } } : null },
          },
  };
  const record = (kind: RecordedReply["kind"], payload: unknown, after?: () => void): Promise<unknown> => {
    if (o.failReplies) return Promise.reject(new Error("Missing Access"));
    state.replies.push({ kind, content: contentOf(payload), ephemeral: false, payload });
    after?.();
    return Promise.resolve({ id: "800000000000000008" });
  };
  const channel = { id: channelId, send: (payload: unknown) => record("send", payload) };
  Object.assign(state, {
    channel,
    inGuild: () => guildId !== null,
    reply: (payload: unknown) => record("reply", payload, () => { state.replied = true; }),
  });
  return state as unknown as MockMessage;
}

/** A stand-in for a discord.js Client: an EventEmitter with a bot user. */
export class MockClient extends EventEmitter {
  readonly user = { id: TEST_IDS.bot, username: "test-bot", tag: "test-bot#0000", bot: true };
  readonly application = { id: TEST_IDS.bot };
  isReady(): boolean {
    return true;
  }
  /** This mock typed as a discord.js Client, for code that wants one. */
  asClient(): Client<true> {
    return this as unknown as Client<true>;
  }
}
