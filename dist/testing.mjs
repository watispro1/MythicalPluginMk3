// ES module entry: re-exports the CommonJS build so both share one instance.
import cjs from "./testing.js";

export const {
  MockClient,
  TEST_IDS,
  createTestHarness,
  mockAutocomplete,
  mockButton,
  mockCommand,
  mockModal,
  mockSelect,
  recordingLogger,
} = cjs;
