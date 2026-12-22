"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.interactionContext = interactionContext;
exports.autocompleteContext = autocompleteContext;
exports.lifecycleContext = lifecycleContext;
exports.eventContext = eventContext;
const reply_1 = require("../reply");
const errors_1 = require("../errors");
function premiumAccess(rt, guildId) {
    const hooks = rt.options.premium;
    return {
        isPremium: async () => (guildId && hooks ? hooks.isPremium(guildId) : false),
        limit: async (key, free) => (guildId && hooks?.limit ? hooks.limit(guildId, key, free) : free),
    };
}
async function useCooldown(rt, plugin, key, ms) {
    if (typeof key !== "string" || !key)
        throw new TypeError("useCooldown needs a non-empty key");
    if (!Number.isFinite(ms) || ms < 0)
        throw new TypeError("useCooldown needs a duration in milliseconds, 0 or more");
    return rt.cooldowns.reserve(`${plugin.name}#${key}`, ms, rt.options.now());
}
/** The fields commands, context menus and components share. */
function interactionContext(rt, plugin, interaction, pass) {
    return {
        plugin: plugin.name,
        guildId: interaction.guildId,
        userId: interaction.user.id,
        config: pass.config.values,
        configIssues: pass.config.issues,
        setConfig: (patch) => {
            if (interaction.guildId === null) {
                return Promise.reject(new errors_1.FrameworkError(errors_1.ERROR_CODES.guildOnly, "setConfig() requires a guild interaction"));
            }
            return rt.setPluginConfig(plugin.name, interaction.guildId, patch);
        },
        level: pass.level,
        branding: rt.options.branding,
        premium: premiumAccess(rt, interaction.guildId),
        log: rt.pluginLogger(plugin.name),
        customId: (handler, ...args) => rt.customId(plugin.name, handler, ...args),
        replyPrivately: (content) => (0, reply_1.safeReply)(interaction, content),
        useCooldown: (key, ms) => useCooldown(rt, plugin, key, ms),
        service: (key) => rt.service(key),
        requireService: (key) => rt.requireService(key),
        emitEvent: (key, payload) => rt.emitEvent(key, payload),
    };
}
function autocompleteContext(rt, plugin, interaction, config, commandPath) {
    return {
        plugin: plugin.name,
        guildId: interaction.guildId,
        userId: interaction.user.id,
        config: config.values,
        configIssues: config.issues,
        branding: rt.options.branding,
        premium: premiumAccess(rt, interaction.guildId),
        log: rt.pluginLogger(plugin.name),
        interaction,
        commandPath,
        service: (key) => rt.service(key),
        requireService: (key) => rt.requireService(key),
    };
}
function lifecycleContext(rt, plugin) {
    return {
        plugin: plugin.name,
        branding: rt.options.branding,
        log: rt.pluginLogger(plugin.name),
        config: (guildId) => rt.pluginConfig(plugin.name, guildId),
        setConfig: (guildId, patch) => rt.setPluginConfig(plugin.name, guildId, patch),
        enabledIn: (guildId) => rt.pluginEnabledIn(plugin.name, guildId),
        useCooldown: (key, ms) => useCooldown(rt, plugin, key, ms),
        on: (event, handler) => rt.scopes.addListener(plugin, event, handler),
        onCleanup: (fn) => rt.scopes.addCleanup(plugin, fn),
        setTimeout: (fn, ms) => rt.scopes.addTimer(plugin, fn, ms, false),
        setInterval: (fn, ms) => rt.scopes.addTimer(plugin, fn, ms, true),
        service: (key) => rt.service(key),
        requireService: (key) => rt.requireService(key),
        emitEvent: (key, payload) => rt.emitEvent(key, payload),
        onEvent: (key, handler) => rt.onPluginEvent(plugin, key, handler),
    };
}
function eventContext(rt, plugin, client) {
    return { ...lifecycleContext(rt, plugin), client };
}
