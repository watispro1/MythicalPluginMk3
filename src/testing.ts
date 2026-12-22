/**
 * Test helpers for plugin authors, from the "/testing" subpath: a mock
 * client, mock interactions that record every reply, a virtual clock, and a
 * harness that runs a plugin through a real Framework without Discord.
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
export {
  TEST_IDS,
  MockClient,
  mockAutocomplete,
  mockButton,
  mockCommand,
  mockContextMenu,
  mockMessage,
  mockModal,
  mockSelect,
  type MockAutocompleteInteraction,
  type MockButtonInteraction,
  type MockCommandInteraction,
  type MockContextMenuInteraction,
  type MockInteractionOptions,
  type MockMessage,
  type MockModalInteraction,
  type MockSelectInteraction,
  type MockState,
  type RecordedReply,
} from "./testing/mocks";
export { createTestClock, type TestClock } from "./testing/clock";
export { customIdInReply, snapshotPayloads, type CustomIdQuery, type PayloadSnapshots, type ReplySource } from "./testing/payloads";
export {
  createTestHarness,
  recordingLogger,
  type InteractionResult,
  type LogLine,
  type TestHarness,
  type TestHarnessOptions,
  type TestSession,
} from "./testing/harness";
