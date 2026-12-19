"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isPlugin = isPlugin;
exports.definePlugin = definePlugin;
exports.defineCommand = defineCommand;
exports.defineComponent = defineComponent;
exports.defineContextMenu = defineContextMenu;
const meta_1 = require("./meta");
const PLUGIN = Symbol.for(`${meta_1.FRAMEWORK_NAME}/plugin`);
function isPlugin(value) {
    return typeof value === "object" && value !== null && value[PLUGIN] === true;
}
/** Tags a definition as a plugin. Validation happens when the registry loads it, so every problem is reported together. */
function definePlugin(definition) {
    return Object.freeze({ [PLUGIN]: true, name: definition.name, definition: definition });
}
/** Identity helpers that give a separately written command or component its plugin's config type. */
function defineCommand(definition) {
    return definition;
}
function defineComponent(definition) {
    return definition;
}
function defineContextMenu(definition) {
    return definition;
}
