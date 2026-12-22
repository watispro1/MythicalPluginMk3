"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.defineButton = defineButton;
exports.defineSelectMenu = defineSelectMenu;
const types_1 = require("./types");
/** Define a versioned button handler with `ctx.interaction` narrowed to `ButtonInteraction`. */
function defineButton(definition) {
    return (0, types_1.defineComponent)({
        ...definition,
        kind: "button",
        run: (ctx) => definition.run(ctx),
    });
}
/** Define a versioned select-menu handler with `ctx.interaction` narrowed to `AnySelectMenuInteraction`. */
function defineSelectMenu(definition) {
    return (0, types_1.defineComponent)({
        ...definition,
        kind: "select",
        run: (ctx) => definition.run(ctx),
    });
}
