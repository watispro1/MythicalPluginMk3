"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isPlugin = isPlugin;
exports.definePlugin = definePlugin;
exports.defineCommand = defineCommand;
exports.defineComponent = defineComponent;
exports.defineButton = defineButton;
exports.defineSelectMenu = defineSelectMenu;
exports.defineContextMenu = defineContextMenu;
exports.defineEvents = defineEvents;
exports.isCommandDefinition = isCommandDefinition;
exports.isComponentDefinition = isComponentDefinition;
exports.isContextMenuDefinition = isContextMenuDefinition;
exports.isEventsDefinition = isEventsDefinition;
const meta_1 = require("./meta");
const PLUGIN = Symbol.for(`${meta_1.FRAMEWORK_NAME}/plugin`);
const COMMAND = Symbol.for(`${meta_1.FRAMEWORK_NAME}/command`);
const COMPONENT = Symbol.for(`${meta_1.FRAMEWORK_NAME}/component`);
const CONTEXT_MENU = Symbol.for(`${meta_1.FRAMEWORK_NAME}/context-menu`);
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
const STALE_COMPONENT_FALLBACK = "That button or menu is from an older version and no longer works. Run the command again to get a fresh one.";
/** Define a versioned button handler with `ctx.interaction` narrowed to `ButtonInteraction`. */
function defineButton(definition) {
    return defineComponent({
        ...definition,
        async run(ctx) {
            if (typeof ctx.interaction.isButton !== "function" || !ctx.interaction.isButton()) {
                ctx.log.warn(`Button handler ${ctx.plugin}/${definition.name} was called by a non-button interaction.`);
                await ctx.replyPrivately(STALE_COMPONENT_FALLBACK);
                return;
            }
            await definition.run(ctx);
        },
    });
}
/** Define a versioned select-menu handler with `ctx.interaction` narrowed to `AnySelectMenuInteraction`. */
function defineSelectMenu(definition) {
    return defineComponent({
        ...definition,
        async run(ctx) {
            if (typeof ctx.interaction.isAnySelectMenu !== "function" || !ctx.interaction.isAnySelectMenu()) {
                ctx.log.warn(`Select menu handler ${ctx.plugin}/${definition.name} was called by a non-select interaction.`);
                await ctx.replyPrivately(STALE_COMPONENT_FALLBACK);
                return;
            }
            await definition.run(ctx);
        },
    });
}
function defineContextMenu(definition) {
    return tag(definition, CONTEXT_MENU);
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
function isEventsDefinition(value) {
    return hasTag(value, EVENTS);
}
