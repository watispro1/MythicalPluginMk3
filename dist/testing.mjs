// ES module entry: re-exports the CommonJS build so both share one instance.
import cjs from "./testing.js";

export const {
  MockClient,
  TEST_IDS,
  createTestHarness,
  mockAutocomplete,
  mockButton,
  mockCommand,
  mockContextMenu,
  mockModal,
  mockSelect,
  recordingLogger,
} = cjs;
