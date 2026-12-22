"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseMessageArgs = parseMessageArgs;
function parseMessageArgs(input) {
    const raw = typeof input === "string" ? input.trim() : "";
    const args = [];
    let current = "";
    let quote = null;
    let token = false;
    for (let i = 0; i < raw.length; i++) {
        const ch = raw.charAt(i);
        if (quote) {
            if (ch === "\\" && i + 1 < raw.length && (raw.charAt(i + 1) === quote || raw.charAt(i + 1) === "\\")) {
                current += raw.charAt(++i);
            }
            else if (ch === quote) {
                quote = null;
            }
            else {
                current += ch;
            }
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            token = true;
        }
        else if (/\s/.test(ch)) {
            if (token) {
                args.push(current);
                current = "";
                token = false;
            }
        }
        else {
            current += ch;
            token = true;
        }
    }
    if (token)
        args.push(current);
    return { raw, args };
}
