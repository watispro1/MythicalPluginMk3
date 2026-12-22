"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordingLogger = recordingLogger;
exports.createTestHarness = createTestHarness;
/**
 * A Framework with a MemoryConfigStore, a MockClient, a recording logger and
 * a virtual clock, attached and (unless `start: false`) loaded and ready. Any
 * framework option can be passed, so tests can set Premium hooks, owners or
 * messages.
 */
const memory_1 = require("../storage/memory");
const framework_1 = require("../runtime/framework");
const mocks_1 = require("./mocks");
const clock_1 = require("./clock");
const payloads_1 = require("./payloads");
/** A logger that keeps every line, so tests can assert what was (or wasn't) logged. */
function recordingLogger() {
    const lines = [];
    const at = (level) => (message, ...args) => void lines.push({ level, message: String(message), args });
    return { lines, logger: { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") } };
}
/** Sends every line to both loggers, so h.logs keeps working with a custom logger. */
function teeLogger(first, second) {
    const at = (level) => (message, ...args) => {
        first[level](message, ...args);
        second[level](message, ...args);
    };
    return { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
}
async function createTestHarness(options) {
    const { lines, logger } = recordingLogger();
    const client = new mocks_1.MockClient();
    const store = options.store ?? new memory_1.MemoryConfigStore();
    const { start = true, clock: clockOption, logger: customLogger, ...rest } = options;
    const clock = clockOption ?? (0, clock_1.createTestClock)();
    const framework = (0, framework_1.createFramework)({
        branding: { name: "Test Bot" },
        logger: customLogger ? teeLogger(customLogger, logger) : logger,
        ...rest,
        now: options.now ?? (() => clock.now()),
        store,
    });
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
    const harness = {
        framework,
        client,
        store,
        clock,
        logs: lines,
        now: () => clock.now(),
        async advance(ms) {
            clock.advance(ms);
            await framework.idle();
        },
        command: (name, o) => run((0, mocks_1.mockCommand)(name, o), (i) => framework.runCommand(i)),
        message: (content, o) => run((0, mocks_1.mockMessage)(content, o), (i) => framework.handleMessage(i)),
        userMenu: (name, o) => run((0, mocks_1.mockContextMenu)("user", name, o), (i) => framework.runContextMenu(i)),
        messageMenu: (name, o) => run((0, mocks_1.mockContextMenu)("message", name, o), (i) => framework.runContextMenu(i)),
        press: (customId, o) => run((0, mocks_1.mockButton)(customId, o), (i) => framework.runComponent(i)),
        select: (customId, values, o) => run((0, mocks_1.mockSelect)(customId, values, o), (i) => framework.runComponent(i)),
        submitModal: (customId, fields, o) => run((0, mocks_1.mockModal)(customId, fields, o), (i) => framework.runComponent(i)),
        async autocomplete(name, focused, o) {
            const i = (0, mocks_1.mockAutocomplete)(name, focused, o);
            await framework.autocomplete(i);
            return i.choices.at(-1) ?? [];
        },
        async emit(event, ...args) {
            client.emit(event, ...args);
            await framework.idle();
        },
        session(defaults = {}) {
            return createSession(harness, defaults);
        },
        payloads() {
            return {
                commands: (0, payloads_1.snapshotPayloads)(framework.commandPayloads()),
                contextMenus: (0, payloads_1.snapshotPayloads)(framework.contextMenuPayloads()),
            };
        },
        async dispose() {
            await framework.unload();
            client.removeAllListeners();
        },
    };
    return harness;
}
function createSession(harness, defaults) {
    let last = null;
    const merge = (o) => ({ ...defaults, ...o });
    const track = (promise) => promise.then((result) => {
        last = result;
        return result;
    });
    return {
        get last() {
            return last;
        },
        command: (name, o) => track(harness.command(name, merge(o))),
        message: (content, o) => track(harness.message(content, merge(o))),
        userMenu: (name, o) => track(harness.userMenu(name, merge(o))),
        messageMenu: (name, o) => track(harness.messageMenu(name, merge(o))),
        press: (customId, o) => track(harness.press(customId, merge(o))),
        select: (customId, values, o) => track(harness.select(customId, values, merge(o))),
        submitModal: (customId, fields, o) => track(harness.submitModal(customId, fields, merge(o))),
        autocomplete: (name, focused, o) => harness.autocomplete(name, focused, merge(o)),
        pressFromReply(query, o) {
            if (!last)
                return Promise.reject(new Error("pressFromReply() needs an earlier session interaction with a reply"));
            let customId;
            try {
                customId = (0, payloads_1.customIdInReply)(last, query);
            }
            catch (error) {
                return Promise.reject(error instanceof Error ? error : new Error(String(error)));
            }
            return track(harness.press(customId, merge(o)));
        },
    };
}
