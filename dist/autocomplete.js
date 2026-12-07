"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.filterChoices = filterChoices;
exports.memberChoices = memberChoices;
exports.roleChoices = roleChoices;
exports.channelChoices = channelChoices;
const MAX_CHOICES = 25;
const MAX_TEXT = 100;
function trimChoice(name, value) {
    return {
        name: name.slice(0, MAX_TEXT),
        value: value.slice(0, MAX_TEXT),
    };
}
/** Filter and rank choices against a typed query, respecting Discord's 25-choice / 100-char caps. */
function filterChoices(items, query, limit = MAX_CHOICES) {
    const q = query.trim().toLowerCase();
    const cap = Math.max(1, Math.min(MAX_CHOICES, Math.floor(limit)));
    const starts = [];
    const contains = [];
    for (const item of items) {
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
        list.push({ name: `${label} (${m.id})`, value: m.id });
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
