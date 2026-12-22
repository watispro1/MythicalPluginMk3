"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isPlugin = isPlugin;
exports.definePlugin = definePlugin;
exports.defineCommand = defineCommand;
exports.defineComponent = defineComponent;
exports.defineContextMenu = defineContextMenu;
exports.defineMessageCommand = defineMessageCommand;
exports.defineEvents = defineEvents;
exports.isCommandDefinition = isCommandDefinition;
exports.isComponentDefinition = isComponentDefinition;
exports.isContextMenuDefinition = isContextMenuDefinition;
exports.isMessageCommandDefinition = isMessageCommandDefinition;
exports.isEventsDefinition = isEventsDefinition;
const meta_1 = require("./meta");
const PLUGIN = Symbol.for(`${meta_1.FRAMEWORK_NAME}/plugin`);
const COMMAND = Symbol.for(`${meta_1.FRAMEWORK_NAME}/command`);
const COMPONENT = Symbol.for(`${meta_1.FRAMEWORK_NAME}/component`);
const CONTEXT_MENU = Symbol.for(`${meta_1.FRAMEWORK_NAME}/context-menu`);
const MESSAGE_COMMAND = Symbol.for(`${meta_1.FRAMEWORK_NAME}/message-command`);
const EVENTS = Symbol.for(`${meta_1.FRAMEWORK_NAME}/events`);
/** Adds a non-enumerable marker so the CLI can find standalone definitions. Frozen objects keep working untagged. */
function tag(value, key) {
    try {
        Object.defineProperty(value, key, { value: true, enumerable: false, configurable: true });
    }
    catch {
        // A frozen definition cannot carry the marker; the framework itself does not need it.
    }
    return value;
}
function hasTag(value, key) {
    return typeof value === "object" && value !== null && value[key] === true;
}
function isPlugin(value) {
    return typeof value === "object" && value !== null && value[PLUGIN] === true;
}
/** Tags a definition as a plugin. Validation happens when the registry loads it, so every problem is reported together. */
function definePlugin(definition) {
    return Object.freeze({ [PLUGIN]: true, name: definition.name, definition: definition });
}
/** Identity helpers that give a separately written command or component its config type. */
function defineCommand(definition) {
    return tag(definition, COMMAND);
}
function defineComponent(definition) {
    return tag(definition, COMPONENT);
}
function defineContextMenu(definition) {
    return tag(definition, CONTEXT_MENU);
}
/** Tags a text (prefix) command for `plugins`, `app: { messageCommands }` and `mythical validate`. */
function defineMessageCommand(definition) {
    return tag(definition, MESSAGE_COMMAND);
}
/** Tags a map of client event handlers for `createFramework({ app: { events } })` and `mythical validate`. */
function defineEvents(events) {
    return tag(events, EVENTS);
}
function isCommandDefinition(value) {
    return hasTag(value, COMMAND);
}
function isComponentDefinition(value) {
    return hasTag(value, COMPONENT);
}
function isContextMenuDefinition(value) {
    return hasTag(value, CONTEXT_MENU);
}
function isMessageCommandDefinition(value) {
    return hasTag(value, MESSAGE_COMMAND);
}
function isEventsDefinition(value) {
    return hasTag(value, EVENTS);
}
