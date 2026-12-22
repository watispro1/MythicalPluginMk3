// ES module entry: re-exports the CommonJS build so both share one instance.
import cjs from "./testing.js";

export const {
  MockClient,
  TEST_IDS,
  createTestClock,
  createTestHarness,
  customIdInReply,
  mockAutocomplete,
  mockButton,
  mockCommand,
  mockContextMenu,
  mockMessage,
  mockModal,
  mockSelect,
  recordingLogger,
  snapshotPayloads,
} = cjs;
