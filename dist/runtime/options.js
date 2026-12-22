"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_MESSAGES = void 0;
exports.prefixFromName = prefixFromName;
exports.resolveOptions = resolveOptions;
const permissions_1 = require("../permissions");
const errors_1 = require("../errors");
const customId_1 = require("../customId");
const node_crypto_1 = require("node:crypto");
exports.DEFAULT_MESSAGES = {
    guildOnly: () => "This command only works in a server.",
    missingLevel: (required, current) => `You need ${(0, permissions_1.describeLevel)(required)} to use this; you have ${(0, permissions_1.describeLevel)(current)}.`,
    permissionsUnavailable: () => "I can't check this server's permission settings right now, so I didn't run that. Try again in a moment.",
    premiumOnly: (botName) => `This needs ${botName} Premium in this server.`,
    cooldown: (label, wait) => `Please wait ${wait}s before using ${label} again.`,
    notYours: (label) => `These buttons belong to whoever ran ${label}. Run it yourself to get your own.`,
    staleComponent: () => "That button or menu is from an older version and no longer works. Run the command again to get a fresh one.",
    failed: (errorId) => `Something went wrong. Error ID: ${errorId}`,
    pluginDisabled: (label, scope) => (scope === "guild" ? `${label} is turned off in this server.` : `${label} is turned off right now.`),
    missingBotPermissions: (permissions) => `I need the following permission${permissions.length === 1 ? "" : "s"} to run that: ${permissions.join(", ")}.`,
};
const SILENT = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };
const ERROR_ID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** Eight characters from a cryptographic source, without the look-alikes I, L, O and U. */
function defaultErrorId() {
    return Array.from((0, node_crypto_1.randomBytes)(8), (b) => ERROR_ID_ALPHABET[b % 32]).join("");
}
/** The messages option without entries set to undefined, so they can't erase a default. Wrong types are reported. */
function checkMessages(messages, issues) {
    if (messages === undefined)
        return {};
    if (typeof messages !== "object" || messages === null) {
        issues.push({ path: "messages", message: "must be an object of functions" });
        return {};
    }
    const out = {};
    for (const [key, value] of Object.entries(messages)) {
        if (value === undefined)
            continue;
        // Keys the framework doesn't send are ignored, as before.
        if (!(key in exports.DEFAULT_MESSAGES))
            continue;
        if (typeof value !== "function")
            issues.push({ path: `messages.${key}`, message: "must be a function returning text" });
        else
            out[key] = value;
    }
    return out;
}
function isBigIntList(value) {
    return Array.isArray(value) && value.every((v) => typeof v === "bigint");
}
function prefixFromName(name) {
    return name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16) || "bot";
}
/** Checks options and fills defaults. Throws one DefinitionError listing every bad option. */
function resolveOptions(options) {
    const issues = [];
    const name = options.branding?.name;
    if (typeof name !== "string" || !name.trim())
        issues.push({ path: "branding.name", message: "is required" });
    if (!options.store || typeof options.store.load !== "function")
        issues.push({ path: "store", message: "must implement ConfigStore" });
    if (options.plugins !== undefined && !Array.isArray(options.plugins))
        issues.push({ path: "plugins", message: "must be an array" });
    const app = options.app;
    if (app !== undefined && (typeof app !== "object" || app === null || Array.isArray(app))) {
        issues.push({ path: "app", message: "must be an object of commands, messageCommands, components, contextMenus, events and config" });
    }
    const prefix = options.customIdPrefix ?? prefixFromName(typeof name === "string" ? name : "");
    if (!(0, customId_1.isValidPrefix)(prefix))
        issues.push({ path: "customIdPrefix", message: "must be 1-16 lowercase letters, digits or -" });
    const prefixInput = options.prefix === undefined ? "!" : options.prefix;
    const prefixList = typeof prefixInput === "string" ? [prefixInput] : Array.isArray(prefixInput) ? prefixInput : [];
    const badPrefix = !prefixList.length || prefixList.some((p) => typeof p !== "string" || p.length < 1 || p.length > 16 || /\s/.test(p));
    if (badPrefix)
        issues.push({ path: "prefix", message: "must be a string or list of non-empty strings without spaces (1-16 characters)" });
    else if (new Set(prefixList).size !== prefixList.length)
        issues.push({ path: "prefix", message: "must not list a prefix twice" });
    const cooldown = options.defaultCooldownMs ?? 0;
    if (!Number.isInteger(cooldown) || cooldown < 0)
        issues.push({ path: "defaultCooldownMs", message: "must be a whole number, 0 or more" });
    if (options.botOwnerIds?.some((id) => !/^\d{17,20}$/.test(id)))
        issues.push({ path: "botOwnerIds", message: "must be Discord user ids" });
    if (options.overrideConfig !== undefined && typeof options.overrideConfig !== "function")
        issues.push({ path: "overrideConfig", message: "must be a function" });
    for (const key of ["onError", "newErrorId", "now"]) {
        if (options[key] !== undefined && typeof options[key] !== "function")
            issues.push({ path: key, message: "must be a function" });
    }
    const ttl = options.configCacheTtlMs;
    if (ttl !== undefined && (typeof ttl !== "number" || !Number.isFinite(ttl) || ttl < 0))
        issues.push({ path: "configCacheTtlMs", message: "must be a number of milliseconds, 0 or more" });
    const drain = options.drainTimeoutMs;
    if (drain !== undefined && (typeof drain !== "number" || Number.isNaN(drain) || drain < 0))
        issues.push({ path: "drainTimeoutMs", message: "must be a number of milliseconds, 0 or more" });
    const readError = options.onConfigReadError;
    if (readError !== undefined && readError !== "throw" && readError !== "defaults")
        issues.push({ path: "onConfigReadError", message: 'must be "throw" or "defaults"' });
    const rules = options.levelRules;
    if (rules !== undefined && (typeof rules !== "object" || rules === null || !isBigIntList(rules.admin) || !isBigIntList(rules.moderator))) {
        issues.push({ path: "levelRules", message: "must have admin and moderator lists of permission bits (bigint)" });
    }
    if (options.premium !== undefined && (typeof options.premium?.isPremium !== "function" || (options.premium.limit !== undefined && typeof options.premium.limit !== "function"))) {
        issues.push({ path: "premium", message: "must have an isPremium function (and limit, if set, must be a function)" });
    }
    const messages = checkMessages(options.messages, issues);
    for (const key of ["disabledPlugins", "reservedCommands"]) {
        const list = options[key];
        if (list !== undefined && (!Array.isArray(list) || list.some((v) => typeof v !== "string")))
            issues.push({ path: key, message: "must be a list of names" });
    }
    const mwList = options.middleware;
    if (mwList !== undefined && (!Array.isArray(mwList) || mwList.some((fn) => typeof fn !== "function"))) {
        issues.push({ path: "middleware", message: "must be a list of functions" });
    }
    if (issues.length)
        throw new errors_1.DefinitionError("Framework options are invalid", issues);
    return {
        branding: Object.freeze({ ...options.branding }),
        store: options.store,
        customIdPrefix: prefix,
        configCacheTtlMs: options.configCacheTtlMs ?? 60_000,
        onConfigReadError: options.onConfigReadError ?? "throw",
        defaultCooldownMs: cooldown,
        levelRules: options.levelRules ?? permissions_1.DEFAULT_LEVEL_RULES,
        botOwnerIds: Object.freeze([...(options.botOwnerIds ?? [])]),
        premium: options.premium ?? null,
        overrideConfig: options.overrideConfig ?? null,
        disabledPlugins: Object.freeze([...(options.disabledPlugins ?? [])]),
        prefixes: Object.freeze([...prefixList]),
        reservedCommands: Object.freeze([...(options.reservedCommands ?? [])]),
        messages: Object.freeze({ ...exports.DEFAULT_MESSAGES, ...messages }),
        logger: options.logger ?? SILENT,
        onError: options.onError ?? null,
        newErrorId: options.newErrorId ?? defaultErrorId,
        drainTimeoutMs: options.drainTimeoutMs ?? 10_000,
        middleware: Object.freeze([...(options.middleware ?? [])]),
        now: options.now ?? (() => Date.now()),
    };
}
