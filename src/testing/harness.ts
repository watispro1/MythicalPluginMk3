/**
 * A Framework with a MemoryConfigStore, a MockClient, a recording logger and
 * a virtual clock, attached and (unless `start: false`) loaded and ready. Any
 * framework option can be passed, so tests can set Premium hooks, owners or
 * messages.
 */
import { MemoryConfigStore } from "../storage/memory";
import { createFramework, type Framework } from "../runtime/framework";
import type { FrameworkOptions } from "../runtime/options";
import type { ConfigSchema } from "../config/schema";
import type { FrameworkLogger } from "../types";
import {
  MockClient,
  mockAutocomplete,
  mockButton,
  mockCommand,
  mockContextMenu,
  mockMessage,
  mockModal,
  mockSelect,
  type MockButtonInteraction,
  type MockCommandInteraction,
  type MockContextMenuInteraction,
  type MockInteractionOptions,
  type MockMessage,
  type MockModalInteraction,
  type MockSelectInteraction,
  type MockState,
  type RecordedReply,
} from "./mocks";
import { createTestClock, type TestClock } from "./clock";
import { customIdInReply, snapshotPayloads, type CustomIdQuery, type PayloadSnapshots } from "./payloads";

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

/** Sends every line to both loggers, so h.logs keeps working with a custom logger. */
function teeLogger(first: FrameworkLogger, second: FrameworkLogger): FrameworkLogger {
  const at = (level: LogLine["level"]) => (message: string, ...args: unknown[]): void => {
    first[level](message, ...args);
    second[level](message, ...args);
  };
  return { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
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
  userMenu(name: string, o?: MockInteractionOptions & { readonly targetId?: string }): Promise<InteractionResult<MockContextMenuInteraction>>;
  messageMenu(name: string, o?: MockInteractionOptions & { readonly targetId?: string }): Promise<InteractionResult<MockContextMenuInteraction>>;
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
  userMenu(name: string, o?: MockInteractionOptions & { readonly targetId?: string }): Promise<InteractionResult<MockContextMenuInteraction>>;
  messageMenu(name: string, o?: MockInteractionOptions & { readonly targetId?: string }): Promise<InteractionResult<MockContextMenuInteraction>>;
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

export async function createTestHarness<S extends ConfigSchema = ConfigSchema>(options: TestHarnessOptions<S>): Promise<TestHarness> {
  const { lines, logger } = recordingLogger();
  const client = new MockClient();
  const store = options.store ?? new MemoryConfigStore();
  const { start = true, clock: clockOption, logger: customLogger, ...rest } = options;
  const clock = clockOption ?? createTestClock();
  const framework = createFramework({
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
  const harness: TestHarness = {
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
    command: (name, o) => run(mockCommand(name, o), (i) => framework.runCommand(i)),
    message: (content, o) => run(mockMessage(content, o), (i) => framework.handleMessage(i)),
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
    session(defaults = {}) {
      return createSession(harness, defaults);
    },
    payloads(): PayloadSnapshots {
      return {
        commands: snapshotPayloads(framework.commandPayloads()),
        contextMenus: snapshotPayloads(framework.contextMenuPayloads()),
      };
    },
    async dispose() {
      await framework.unload();
      client.removeAllListeners();
    },
  };
  return harness;
}

function createSession(harness: TestHarness, defaults: MockInteractionOptions): TestSession {
  let last: InteractionResult | null = null;
  const merge = (o?: MockInteractionOptions): MockInteractionOptions => ({ ...defaults, ...o });
  const track = <T extends InteractionResult>(promise: Promise<T>): Promise<T> =>
    promise.then((result) => {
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
      if (!last) return Promise.reject(new Error("pressFromReply() needs an earlier session interaction with a reply"));
      let customId: string;
      try {
        customId = customIdInReply(last, query);
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)));
      }
      return track(harness.press(customId, merge(o)));
    },
  };
}

