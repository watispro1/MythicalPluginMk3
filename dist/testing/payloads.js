"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.customIdInReply = customIdInReply;
exports.snapshotPayloads = snapshotPayloads;
function toPlain(node) {
    if (typeof node === "object" && node !== null && typeof node.toJSON === "function") {
        return node.toJSON();
    }
    return node;
}
function collect(node, out) {
    const plain = toPlain(node);
    if (typeof plain !== "object" || plain === null)
        return;
    const obj = plain;
    const id = obj["custom_id"] ?? obj["customId"];
    if (typeof id === "string" && id.length > 0) {
        const label = obj["label"];
        out.push({ customId: id, label: typeof label === "string" ? label : null });
    }
    const children = obj["components"];
    if (Array.isArray(children))
        for (const child of children)
            collect(child, out);
}
/**
 * The customId of a button or select menu in a reply, e.g. after a command
 * answered with confirmButtons(). Searches the replies in order, then every
 * component in each reply. Throws a clear error when nothing matches.
 */
function customIdInReply(source, query = {}) {
    const replies = "replies" in source && Array.isArray(source.replies) ? source.replies : [source];
    const found = [];
    for (const reply of replies)
        collect(reply.payload, found);
    const matches = query.label === undefined ? found : found.filter((c) => c.label === query.label);
    const index = query.index ?? 0;
    if (!Number.isInteger(index) || index < 0)
        throw new TypeError("index must be a whole number, 0 or more");
    const picked = matches[index];
    if (!picked) {
        const where = query.label === undefined ? "the reply" : `the reply with label "${query.label}"`;
        const seen = found.length ? ` Components found: ${found.map((c) => `${c.label ?? "?"}->${c.customId}`).join(", ")}.` : " The reply has no components.";
        throw new Error(`No matching component in ${where}.${seen}`);
    }
    return picked.customId;
}
function compareText(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
}
function normalize(value) {
    if (Array.isArray(value))
        return value.map(normalize);
    if (value && typeof value === "object") {
        const entries = Object.entries(value)
            .filter(([, v]) => v !== undefined)
            .sort(([a], [b]) => compareText(a, b));
        const out = {};
        for (const [k, v] of entries)
            out[k] = normalize(v);
        return out;
    }
    return typeof value === "bigint" ? value.toString() : value;
}
function payloadKey(payload) {
    const p = payload;
    const name = typeof p?.name === "string" ? p.name : "";
    return JSON.stringify(p?.type ?? 1).padStart(4, "0") + name;
}
/**
 * A stable, JSON-safe copy of registration payloads: object keys sorted, and
 * the list sorted by command type and name. Two equal command sets always give
 * the same value, so tests can compare snapshots directly.
 */
function snapshotPayloads(payloads) {
    const normalized = payloads.map((p) => normalize(p));
    normalized.sort((a, b) => compareText(payloadKey(a), payloadKey(b)));
    return normalized;
}
