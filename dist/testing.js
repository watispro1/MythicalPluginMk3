"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MockClient = exports.TEST_IDS = void 0;
exports.mockCommand = mockCommand;
exports.mockContextMenu = mockContextMenu;
exports.mockButton = mockButton;
exports.mockSelect = mockSelect;
exports.mockModal = mockModal;
exports.mockAutocomplete = mockAutocomplete;
exports.recordingLogger = recordingLogger;
exports.createTestHarness = createTestHarness;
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
const node_events_1 = require("node:events");
const discord_js_1 = require("discord.js");
const memory_1 = require("./storage/memory");
const framework_1 = require("./runtime/framework");
/** Made-up but well-formed ids the mocks use by default. */
exports.TEST_IDS = Object.freeze({
    guild: "100000000000000001",
    user: "200000000000000002",
    otherUser: "200000000000000003",
    channel: "300000000000000004",
    role: "400000000000000005",
    bot: "500000000000000006",
});
const EPHEMERAL = 64;
function contentOf(payload) {
    if (typeof payload === "string")
        return payload;
    const content = payload?.content;
    return typeof content === "string" ? content : null;
}
function isEphemeral(payload) {
    const p = payload;
    if (!p || typeof p !== "object")
        return false;
    const flags = p.flags;
    return p.ephemeral === true || (typeof flags === "number" && (flags & EPHEMERAL) !== 0) || (Array.isArray(flags) && flags.includes(EPHEMERAL));
}
function base(kind, o) {
    const guildId = o.guildId === undefined ? exports.TEST_IDS.guild : o.guildId;
    const values = o.options ?? {};
    const state = {
        replies: [],
        replied: false,
        deferred: false,
        ephemeral: null,
        id: "900000000000000009",
        type: kind,
        user: { id: o.userId ?? exports.TEST_IDS.user, username: "tester", bot: false },
        guildId,
        channelId: o.channelId === undefined ? exports.TEST_IDS.channel : o.channelId,
        memberPermissions: guildId ? { bitfield: o.permissions ?? 0n, has: (bit) => ((o.permissions ?? 0n) & bit) === bit } : null,
        appPermissions: o.appPermissions !== undefined ? { bitfield: o.appPermissions, has: (bit) => (o.appPermissions & bit) === bit } : undefined,
        member: guildId ? { roles: [...(o.roleIds ?? [])] } : null,
        guild: guildId ? { id: guildId, ownerId: o.guildOwnerId ?? "999999999999999999" } : null,
        inGuild: () => guildId !== null,
        isRepliable: () => true,
        options: {
            getSubcommand: (required) => {
                if (o.subcommand == null && required !== false)
                    throw new TypeError("No subcommand was given to the mock");
                return o.subcommand ?? null;
            },
            getSubcommandGroup: () => o.subcommandGroup ?? null,
            get: (name) => (name in values ? { name, value: values[name] } : null),
            getString: (name) => (typeof values[name] === "string" ? values[name] : null),
            getInteger: (name) => (typeof values[name] === "number" && Number.isInteger(values[name]) ? values[name] : null),
            getNumber: (name) => (typeof values[name] === "number" ? values[name] : null),
            getBoolean: (name) => (typeof values[name] === "boolean" ? values[name] : null),
        },
    };
    const record = (k, payload, after) => {
        if (o.failReplies)
            return Promise.reject(new Error("Unknown interaction"));
        state.replies.push({ kind: k, content: contentOf(payload), ephemeral: isEphemeral(payload), payload });
        after?.();
        return Promise.resolve({ id: "800000000000000008" });
    };
    Object.assign(state, {
        reply: (p) => record("reply", p, () => { state.replied = true; state.ephemeral = isEphemeral(p); }),
        deferReply: (p) => record("deferReply", p, () => { state.deferred = true; state.ephemeral = isEphemeral(p); }),
        editReply: (p) => record("editReply", p, () => { state.replied = true; }),
        followUp: (p) => record("followUp", p),
        update: (p) => record("update", p, () => { state.replied = true; }),
        deferUpdate: (p) => record("deferUpdate", p, () => { state.deferred = true; }),
        showModal: (p) => record("showModal", p, () => { state.replied = true; }),
    });
    return state;
}
const guards = (kind) => ({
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
function mockCommand(commandName, o = {}) {
    const parts = commandName.trim().split(/\s+/);
    const name = parts[0] ?? commandName;
    const parsed = parts.length === 3 && o.subcommandGroup === undefined && o.subcommand === undefined
        ? { ...o, subcommandGroup: parts[1], subcommand: parts[2] }
        : parts.length === 2 && o.subcommand === undefined
            ? { ...o, subcommand: parts[1] }
            : o;
    return Object.assign(base("command", parsed), guards("command"), { commandName: name });
}
/** A user or message context menu interaction. */
function mockContextMenu(kind, commandName, o = {}) {
    const targetId = o.targetId ?? (kind === "user" ? exports.TEST_IDS.otherUser : "700000000000000007");
    const commandType = kind === "user" ? discord_js_1.ApplicationCommandType.User : discord_js_1.ApplicationCommandType.Message;
    return Object.assign(base("contextMenu", o), guards(kind === "user" ? "userMenu" : "messageMenu"), {
        commandName,
        commandType,
        targetId,
        targetUser: kind === "user" ? { id: targetId, username: "target", bot: false } : undefined,
        targetMessage: kind === "message" ? { id: targetId, content: "target message" } : undefined,
    });
}
/** A button press on a customId. */
function mockButton(customId, o = {}) {
    return Object.assign(base("button", o), guards("button"), { customId, message: { id: "700000000000000007" } });
}
/** A string select menu choice. */
function mockSelect(customId, values, o = {}) {
    return Object.assign(base("select", o), guards("select"), { customId, values: [...values] });
}
/** A modal submission; `fields` are the text inputs by customId. */
function mockModal(customId, fields, o = {}) {
    const getTextInputValue = (id) => {
        if (!(id in fields))
            throw new TypeError(`The mock modal has no field "${id}"`);
        return fields[id];
    };
    return Object.assign(base("modal", o), guards("modal"), { customId, fields: { getTextInputValue, getField: (id) => ({ customId: id, value: getTextInputValue(id) }) } });
}
/** An autocomplete request; `focused` is what the member typed. Every respond() is kept in `choices`. */
function mockAutocomplete(commandName, focused, o = {}) {
    const state = base("autocomplete", o);
    const choices = [];
    const opts = state.options;
    opts.getFocused = (full) => (full ? { name: o.focusedName ?? "query", value: focused } : focused);
    return Object.assign(state, guards("autocomplete"), {
        commandName,
        choices,
        respond: (list) => {
            choices.push(list);
            state.replies.push({ kind: "respond", content: null, ephemeral: false, payload: list });
            return Promise.resolve();
        },
    });
}
/** A stand-in for a discord.js Client: an EventEmitter with a bot user. */
class MockClient extends node_events_1.EventEmitter {
    user = { id: exports.TEST_IDS.bot, username: "test-bot", tag: "test-bot#0000", bot: true };
    application = { id: exports.TEST_IDS.bot };
    isReady() {
        return true;
    }
    /** This mock typed as a discord.js Client, for code that wants one. */
    asClient() {
        return this;
    }
}
exports.MockClient = MockClient;
/** A logger that keeps every line, so tests can assert what was (or wasn't) logged. */
function recordingLogger() {
    const lines = [];
    const at = (level) => (message, ...args) => void lines.push({ level, message: String(message), args });
    return { lines, logger: { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") } };
}
/**
 * A Framework with a MemoryConfigStore, a MockClient and a recording logger,
 * attached and (unless `start: false`) loaded and ready. Any framework option
 * can be passed, so tests can set Premium hooks, owners or messages.
 */
async function createTestHarness(options) {
    const { lines, logger } = recordingLogger();
    const client = new MockClient();
    const store = options.store ?? new memory_1.MemoryConfigStore();
    const { start = true, ...rest } = options;
    const framework = (0, framework_1.createFramework)({ branding: { name: "Test Bot" }, logger, ...rest, store });
    framework.attach(client.asClient());
    if (start) {
        await framework.load();
        await framework.ready(client.asClient());
    }
    const run = async (interaction, dispatch) => {
        let handled;
        let error;
        try {
            handled = await dispatch(interaction);
        }
        catch (e) {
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
