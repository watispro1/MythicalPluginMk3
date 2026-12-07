"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readModalFields = readModalFields;
exports.defineModal = defineModal;
exports.pagedSelectMenu = pagedSelectMenu;
exports.replyAndFollowUp = replyAndFollowUp;
const types_1 = require("./types");
const reply_1 = require("./reply");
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
        if (rule.required && !raw)
            errors.push(`${rule.id} is required.`);
        if (rule.minLength !== undefined && raw.length < rule.minLength)
            errors.push(`${rule.id} must be at least ${rule.minLength} characters.`);
        if (rule.maxLength !== undefined && raw.length > rule.maxLength)
            errors.push(`${rule.id} must be at most ${rule.maxLength} characters.`);
        values[rule.id] = raw;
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
    const size = Math.max(1, Math.min(25, Math.floor(pageSize)));
    const totalPages = Math.max(1, Math.ceil(options.length / size));
    const safePage = Math.max(0, Math.min(totalPages - 1, Math.floor(page)));
    const slice = options.slice(safePage * size, (safePage + 1) * size).map((o) => ({
        label: o.label.slice(0, 100),
        value: o.value.slice(0, 100),
        ...(o.description ? { description: o.description.slice(0, 100) } : {}),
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
