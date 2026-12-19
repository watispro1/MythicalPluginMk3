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
import {
  ApplicationCommandType,
  type AutocompleteInteraction,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type ClientEvents,
  type ContextMenuCommandInteraction,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import { MemoryConfigStore } from "./storage/memory";
import { createFramework, type Framework } from "./runtime/framework";
import type { FrameworkOptions } from "./runtime/options";
import type { ContextMenuKind, FrameworkLogger } from "./types";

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

/** One line a recording logger was given. */
export interface LogLine {
  readonly level: "debug" | "info" | "warn" | "error";
  readonly message: string;
  readonly args: readonly unknown[];
}

/** A logger that keeps every line, so tests can assert what was (or wasn't) logged. */
export function recordingLogger(): { readonly lines: LogLine[]; readonly logger: FrameworkLogger } {
  const lines: LogLine[] = [];
  const at = (level: LogLine["level"]) => (message: string, ...args: unknown[]) => void lines.push({ level, message: String(message), args });
  return { lines, logger: { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") } };
}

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
  userMenu(name: string, o?: MockInteractionOptions & { readonly targetId?: string }): Promise<InteractionResult<MockContextMenuInteraction>>;
  messageMenu(name: string, o?: MockInteractionOptions & { readonly targetId?: string }): Promise<InteractionResult<MockContextMenuInteraction>>;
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
export async function createTestHarness(options: TestHarnessOptions): Promise<TestHarness> {
  const { lines, logger } = recordingLogger();
  const client = new MockClient();
  const store = options.store ?? new MemoryConfigStore();
  const { start = true, ...rest } = options;
  const framework = createFramework({ branding: { name: "Test Bot" }, logger, ...rest, store });
  framework.attach(client.asClient());
  if (start) {
    await framework.load();
    await framework.ready(client.asClient());
  }
  const run = async <I extends MockState>(interaction: I, dispatch: (i: I) => Promise<boolean>): Promise<InteractionResult<I>> => {
    let handled: boolean;
    let error: unknown;
    try {
      handled = await dispatch(interaction);
    } catch (e) {
      handled = true;
      error = e;
    }
    const texts = interaction.replies.filter((r) => r.content !== null);
    return { handled, replies: interaction.replies, lastReply: texts.at(-1)?.content ?? null, error, interaction };
  };
  return {
    framework,
    client,
    store,
    logs: lines,
    command: (name, o) => run(mockCommand(name, o), (i) => framework.runCommand(i)),
    userMenu: (name, o) => run(mockContextMenu("user", name, o), (i) => framework.runContextMenu(i)),
    messageMenu: (name, o) => run(mockContextMenu("message", name, o), (i) => framework.runContextMenu(i)),
    press: (customId, o) => run(mockButton(customId, o), (i) => framework.runComponent(i)),
    select: (customId, values, o) => run(mockSelect(customId, values, o), (i) => framework.runComponent(i)),
    submitModal: (customId, fields, o) => run(mockModal(customId, fields, o), (i) => framework.runComponent(i)),
    async autocomplete(name, focused, o) {
      const i = mockAutocomplete(name, focused, o);
      await framework.autocomplete(i);
      return i.choices.at(-1) ?? [];
    },
    async emit(event, ...args) {
      client.emit(event, ...args);
      await framework.idle();
    },
    async dispose() {
      await framework.unload();
      client.removeAllListeners();
    },
  };
}
