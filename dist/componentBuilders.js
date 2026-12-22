"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.defineButton = defineButton;
exports.defineSelectMenu = defineSelectMenu;
const types_1 = require("./types");
const STALE_COMPONENT_FALLBACK = "That button or menu is from an older version and no longer works. Run the command again to get a fresh one.";
/** Define a versioned button handler with `ctx.interaction` narrowed to `ButtonInteraction`. */
function defineButton(definition) {
    return (0, types_1.defineComponent)({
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
    return (0, types_1.defineComponent)({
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
