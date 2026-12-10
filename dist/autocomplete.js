"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.truncateText = truncateText;
exports.filterChoices = filterChoices;
exports.memberChoices = memberChoices;
exports.roleChoices = roleChoices;
exports.channelChoices = channelChoices;
const MAX_CHOICES = 25;
const MAX_TEXT = 100;
/**
 * Cut text to `max` UTF-16 units without splitting an emoji or other
 * surrogate pair, which Discord would reject.
 */
function truncateText(text, max) {
    if (text.length <= max)
        return text;
    let end = Math.max(0, max);
    const code = text.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff)
        end -= 1;
    return text.slice(0, end);
}
function trimChoice(name, value) {
    return {
        name: truncateText(name, MAX_TEXT),
        value: truncateText(value, MAX_TEXT),
    };
}
/** "label (id)" cut so the id always survives, since members tell same-named entries apart by it. */
function labelWithId(label, id) {
    const suffix = ` (${id})`;
    return `${truncateText(label, Math.max(1, MAX_TEXT - suffix.length))}${suffix}`;
}
/** Filter and rank choices against a typed query, respecting Discord's 25-choice / 100-char caps. */
function filterChoices(items, query, limit = MAX_CHOICES) {
    const q = (typeof query === "string" ? query : "").trim().toLowerCase();
    const cap = Number.isFinite(limit) ? Math.max(1, Math.min(MAX_CHOICES, Math.floor(limit))) : MAX_CHOICES;
    const starts = [];
    const contains = [];
    for (const item of items) {
        // Discord rejects a choice with an empty name or value.
        if (!item.name || !item.value)
            continue;
        if (starts.length >= cap)
            break;
        const n = item.name.toLowerCase();
        const v = item.value.toLowerCase();
        if (!q || n.startsWith(q) || v.startsWith(q))
            starts.push(trimChoice(item.name, item.value));
        else if (n.includes(q) || v.includes(q))
            contains.push(trimChoice(item.name, item.value));
    }
    return [...starts, ...contains].slice(0, cap);
}
/** Build autocomplete choices from guild member snapshots. */
function memberChoices(members, query) {
    const list = [];
    for (const m of members) {
        const label = m.displayName || m.user?.username || m.id;
        list.push({ name: labelWithId(label, m.id), value: m.id });
    }
    return filterChoices(list, query);
}
/** Build autocomplete choices from guild roles (excluding @everyone by default). */
function roleChoices(roles, query, options = {}) {
    const list = [];
    for (const r of roles) {
        if (r.name === "@everyone")
            continue;
        if (!options.includeManaged && r.managed)
            continue;
        list.push({ name: `@${r.name}`, value: r.id });
    }
    return filterChoices(list, query);
}
/** Build autocomplete choices from guild channels. */
function channelChoices(channels, query) {
    const list = [];
    for (const c of channels) {
        list.push({ name: `#${c.name}`, value: c.id });
    }
    return filterChoices(list, query);
}
