"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readModalFields = readModalFields;
exports.defineModal = defineModal;
exports.pagedSelectMenu = pagedSelectMenu;
exports.replyAndFollowUp = replyAndFollowUp;
exports.confirmButtons = confirmButtons;
exports.paginateItems = paginateItems;
exports.paginationButtons = paginationButtons;
const discord_js_1 = require("discord.js");
const types_1 = require("./types");
const reply_1 = require("./reply");
const autocomplete_1 = require("./autocomplete");
/** Read and validate modal text inputs against declarative field rules. */
function readModalFields(interaction, rules) {
    const values = {};
    const errors = [];
    for (const rule of rules) {
        let raw;
        try {
            raw = interaction.fields.getTextInputValue(rule.id).trim();
        }
        catch {
            raw = "";
        }
        values[rule.id] = raw;
        if (!raw) {
            // An optional field left empty is fine whatever its length rules say.
            if (rule.required)
                errors.push(`${rule.id} is required.`);
            continue;
        }
        if (rule.minLength !== undefined && raw.length < rule.minLength)
            errors.push(`${rule.id} must be at least ${rule.minLength} characters.`);
        if (rule.maxLength !== undefined && raw.length > rule.maxLength)
            errors.push(`${rule.id} must be at most ${rule.maxLength} characters.`);
    }
    return errors.length ? { ok: false, errors } : { ok: true, values };
}
/** Define a versioned modal submit component with typed field extraction and validation. */
function defineModal(def) {
    const rules = def.fields ?? [];
    return (0, types_1.defineComponent)({
        ...def,
        async run(ctx) {
            const interaction = ctx.interaction;
            // A button or menu whose customId points at a modal handler carries no fields.
            if (!interaction.fields || typeof interaction.fields.getTextInputValue !== "function") {
                ctx.log.warn(`Modal handler ${ctx.plugin}/${def.name} was called by an interaction without modal fields.`);
                await ctx.replyPrivately("That form could not be read. Please open it again.");
                return;
            }
            const parsed = readModalFields(interaction, rules);
            if (!parsed.ok) {
                await ctx.replyPrivately(parsed.errors.join("\n"));
                return;
            }
            await def.run({ ...ctx, values: parsed.values });
        },
    });
}
/** Slice select-menu options into Discord's 25-option page limit (100-char labels/values). */
function pagedSelectMenu(options, page = 0, pageSize = 25) {
    const size = Number.isFinite(pageSize) ? Math.max(1, Math.min(25, Math.floor(pageSize))) : 25;
    const totalPages = Math.max(1, Math.ceil(options.length / size));
    const safePage = Number.isFinite(page) ? Math.max(0, Math.min(totalPages - 1, Math.floor(page))) : 0;
    const slice = options.slice(safePage * size, (safePage + 1) * size).map((o) => ({
        label: (0, autocomplete_1.truncateText)(o.label, 100),
        value: (0, autocomplete_1.truncateText)(o.value, 100),
        ...(o.description ? { description: (0, autocomplete_1.truncateText)(o.description, 100) } : {}),
    }));
    return { page: safePage, totalPages, options: slice };
}
/** Send an initial ephemeral reply and a follow-up message cleanly without throwing. */
async function replyAndFollowUp(interaction, initial, followUp) {
    const first = await (0, reply_1.safeReply)(interaction, initial);
    if (!first)
        return false;
    if (!followUp)
        return true;
    return (0, reply_1.safeReply)(interaction, followUp);
}
/** Build an ActionRow with Confirm and Cancel buttons wired to versioned customIds. */
function confirmButtons(confirmCustomId, cancelCustomId, options = {}) {
    const disabled = options.disabled ?? false;
    return new discord_js_1.ActionRowBuilder().addComponents(new discord_js_1.ButtonBuilder()
        .setCustomId(confirmCustomId)
        .setLabel((0, autocomplete_1.truncateText)(options.confirmLabel ?? "Confirm", 80))
        .setStyle(options.confirmStyle ?? discord_js_1.ButtonStyle.Danger)
        .setDisabled(disabled), new discord_js_1.ButtonBuilder()
        .setCustomId(cancelCustomId)
        .setLabel((0, autocomplete_1.truncateText)(options.cancelLabel ?? "Cancel", 80))
        .setStyle(discord_js_1.ButtonStyle.Secondary)
        .setDisabled(disabled));
}
/** Slice any list into clamped, 0-based pages. */
function paginateItems(items, page = 0, pageSize = 10) {
    const size = Number.isFinite(pageSize) ? Math.max(1, Math.floor(pageSize)) : 10;
    const totalPages = Math.max(1, Math.ceil(items.length / size));
    const safePage = Number.isFinite(page) ? Math.max(0, Math.min(totalPages - 1, Math.floor(page))) : 0;
    return {
        page: safePage,
        totalPages,
        totalItems: items.length,
        hasPrev: safePage > 0,
        hasNext: safePage < totalPages - 1,
        items: items.slice(safePage * size, (safePage + 1) * size),
    };
}
/** Build an ActionRow with Previous / Page indicator / Next buttons, auto-disabled at the ends. */
function paginationButtons(prevCustomId, nextCustomId, page, totalPages, options = {}) {
    const safeTotal = Math.max(1, Math.floor(totalPages));
    const safePage = Math.max(0, Math.min(safeTotal - 1, Math.floor(page)));
    const buttons = [
        new discord_js_1.ButtonBuilder()
            .setCustomId(prevCustomId)
            .setLabel((0, autocomplete_1.truncateText)(options.prevLabel ?? "Previous", 80))
            .setStyle(discord_js_1.ButtonStyle.Secondary)
            .setDisabled(safePage <= 0),
    ];
    if (options.pageIndicatorCustomId) {
        buttons.push(new discord_js_1.ButtonBuilder()
            .setCustomId(options.pageIndicatorCustomId)
            .setLabel(`${safePage + 1} / ${safeTotal}`)
            .setStyle(discord_js_1.ButtonStyle.Secondary)
            .setDisabled(true));
    }
    buttons.push(new discord_js_1.ButtonBuilder()
        .setCustomId(nextCustomId)
        .setLabel((0, autocomplete_1.truncateText)(options.nextLabel ?? "Next", 80))
        .setStyle(discord_js_1.ButtonStyle.Secondary)
        .setDisabled(safePage >= safeTotal - 1));
    return new discord_js_1.ActionRowBuilder().addComponents(...buttons);
}
