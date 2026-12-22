"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recordingLogger = exports.createTestHarness = exports.snapshotPayloads = exports.customIdInReply = exports.createTestClock = exports.mockSelect = exports.mockModal = exports.mockMessage = exports.mockContextMenu = exports.mockCommand = exports.mockButton = exports.mockAutocomplete = exports.MockClient = exports.TEST_IDS = void 0;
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
var mocks_1 = require("./testing/mocks");
Object.defineProperty(exports, "TEST_IDS", { enumerable: true, get: function () { return mocks_1.TEST_IDS; } });
Object.defineProperty(exports, "MockClient", { enumerable: true, get: function () { return mocks_1.MockClient; } });
Object.defineProperty(exports, "mockAutocomplete", { enumerable: true, get: function () { return mocks_1.mockAutocomplete; } });
Object.defineProperty(exports, "mockButton", { enumerable: true, get: function () { return mocks_1.mockButton; } });
Object.defineProperty(exports, "mockCommand", { enumerable: true, get: function () { return mocks_1.mockCommand; } });
Object.defineProperty(exports, "mockContextMenu", { enumerable: true, get: function () { return mocks_1.mockContextMenu; } });
Object.defineProperty(exports, "mockMessage", { enumerable: true, get: function () { return mocks_1.mockMessage; } });
Object.defineProperty(exports, "mockModal", { enumerable: true, get: function () { return mocks_1.mockModal; } });
Object.defineProperty(exports, "mockSelect", { enumerable: true, get: function () { return mocks_1.mockSelect; } });
var clock_1 = require("./testing/clock");
Object.defineProperty(exports, "createTestClock", { enumerable: true, get: function () { return clock_1.createTestClock; } });
var payloads_1 = require("./testing/payloads");
Object.defineProperty(exports, "customIdInReply", { enumerable: true, get: function () { return payloads_1.customIdInReply; } });
Object.defineProperty(exports, "snapshotPayloads", { enumerable: true, get: function () { return payloads_1.snapshotPayloads; } });
var harness_1 = require("./testing/harness");
Object.defineProperty(exports, "createTestHarness", { enumerable: true, get: function () { return harness_1.createTestHarness; } });
Object.defineProperty(exports, "recordingLogger", { enumerable: true, get: function () { return harness_1.recordingLogger; } });
