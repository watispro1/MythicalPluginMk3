"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_MESSAGES = void 0;
exports.prefixFromName = prefixFromName;
exports.resolveOptions = resolveOptions;
const permissions_1 = require("../permissions");
const errors_1 = require("../errors");
const customId_1 = require("../customId");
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
};
const SILENT = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };
function defaultErrorId() {
    return Math.random().toString(36).slice(2, 10).toUpperCase();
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
    if (!Array.isArray(options.plugins))
        issues.push({ path: "plugins", message: "must be an array" });
    const prefix = options.customIdPrefix ?? prefixFromName(typeof name === "string" ? name : "");
    if (!(0, customId_1.isValidPrefix)(prefix))
        issues.push({ path: "customIdPrefix", message: "must be 1-16 lowercase letters, digits or -" });
    const cooldown = options.defaultCooldownMs ?? 0;
    if (!Number.isInteger(cooldown) || cooldown < 0)
        issues.push({ path: "defaultCooldownMs", message: "must be a whole number, 0 or more" });
    if (options.botOwnerIds?.some((id) => !/^\d{17,20}$/.test(id)))
        issues.push({ path: "botOwnerIds", message: "must be Discord user ids" });
    if (options.overrideConfig !== undefined && typeof options.overrideConfig !== "function")
        issues.push({ path: "overrideConfig", message: "must be a function" });
    for (const key of ["disabledPlugins", "reservedCommands"]) {
        const list = options[key];
        if (list !== undefined && (!Array.isArray(list) || list.some((v) => typeof v !== "string")))
            issues.push({ path: key, message: "must be a list of names" });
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
        reservedCommands: Object.freeze([...(options.reservedCommands ?? [])]),
        messages: { ...exports.DEFAULT_MESSAGES, ...options.messages },
        logger: options.logger ?? SILENT,
        onError: options.onError ?? null,
        newErrorId: options.newErrorId ?? defaultErrorId,
    };
}
