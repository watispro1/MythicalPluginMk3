"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readOrDefault = readOrDefault;
exports.levelAllows = levelAllows;
exports.passGates = passGates;
/**
 * The checks every command and component goes through before its handler:
 * guild-only, plugin switched on, permission level, Premium, button owner,
 * then cooldown. The first failing check answers the member privately and
 * stops the run.
 */
const discord_js_1 = require("discord.js");
const cooldowns_1 = require("../cooldowns");
const permissions_1 = require("../permissions");
const schema_1 = require("../config/schema");
const reply_1 = require("../reply");
const member_1 = require("./member");
const pluginState_1 = require("./pluginState");
async function readOrDefault(rt, what, read, fallback) {
    try {
        return await read();
    }
    catch (error) {
        if (rt.options.onConfigReadError === "throw")
            throw error;
        rt.options.logger.warn(`Could not read ${what}; using defaults.`, error);
        return fallback;
    }
}
/**
 * A guild's permission overrides, or null when they can't be read. Overrides
 * can restrict as well as grant, so a failed read never falls back to "no
 * overrides" (that could let a member past a restriction); the run stops.
 */
async function readOverrides(rt, guildId) {
    if (!guildId)
        return permissions_1.NO_OVERRIDES;
    try {
        return (await rt.config.get(guildId, permissions_1.PERMISSIONS_STORE_KEY, permissions_1.permissionOverrideSchema)).values;
    }
    catch (error) {
        rt.options.logger.warn(`Could not read permission overrides for guild ${guildId}; refusing the run.`, error);
        return null;
    }
}
/**
 * The level check on its own, without a reply: for autocomplete, which can't
 * answer with a message. Fails closed when the overrides can't be read.
 */
async function levelAllows(rt, interaction, path, declared) {
    const overrides = await readOverrides(rt, interaction.guildId);
    if (!overrides)
        return false;
    const level = (0, permissions_1.memberLevel)((0, member_1.snapshotMember)(interaction), overrides, rt.options.levelRules, rt.options.botOwnerIds);
    return level >= (0, permissions_1.requiredLevel)(path, declared, overrides);
}
function missingBotPermissions(interaction, required) {
    if (!required?.length)
        return [];
    const raw = interaction.appPermissions;
    if (raw === undefined || raw === null)
        return [];
    const bitfield = typeof raw === "bigint" ? raw : typeof raw === "object" && typeof raw.bitfield === "bigint" ? raw.bitfield : null;
    if (bitfield === null)
        return [];
    return new discord_js_1.PermissionsBitField(bitfield).missing(required);
}
async function passGates(rt, input) {
    const { interaction, plugin } = input;
    const messages = rt.options.messages;
    const guildId = interaction.guildId;
    if (input.guildOnly && !guildId) {
        await (0, reply_1.safeReply)(interaction, messages.guildOnly());
        return null;
    }
    if (!rt.isPluginEnabled(plugin.name)) {
        await (0, reply_1.safeReply)(interaction, messages.pluginDisabled(input.label, "bot"));
        return null;
    }
    const schema = plugin.definition.config ?? {};
    const [config, overrides, guildOff] = await Promise.all([
        readOrDefault(rt, `config for plugin ${plugin.name}`, () => (0, pluginState_1.effectiveConfig)(rt, plugin, guildId), { values: (0, schema_1.defaultsOf)(schema), issues: [] }),
        readOverrides(rt, guildId),
        readOrDefault(rt, `plugin switches for guild ${String(guildId)}`, () => (0, pluginState_1.disabledInGuild)(rt, plugin, guildId), false),
    ]);
    if (guildOff) {
        await (0, reply_1.safeReply)(interaction, messages.pluginDisabled(input.label, "guild"));
        return null;
    }
    if (!overrides) {
        await (0, reply_1.safeReply)(interaction, messages.permissionsUnavailable());
        return null;
    }
    const level = (0, permissions_1.memberLevel)((0, member_1.snapshotMember)(interaction), overrides, rt.options.levelRules, rt.options.botOwnerIds);
    const needed = (0, permissions_1.requiredLevel)(input.path, input.level, overrides);
    if (level < needed) {
        await (0, reply_1.safeReply)(interaction, messages.missingLevel(needed, level));
        return null;
    }
    if (input.premiumOnly) {
        const premium = guildId && rt.options.premium ? await rt.options.premium.isPremium(guildId) : false;
        if (!premium) {
            await (0, reply_1.safeReply)(interaction, messages.premiumOnly(rt.options.branding.name));
            return null;
        }
    }
    // An owner-only component whose id lost its owner argument ("") belongs to nobody, so it is refused too.
    if (input.ownerId !== undefined && input.ownerId !== null && input.ownerId !== interaction.user.id) {
        await (0, reply_1.safeReply)(interaction, messages.notYours(input.label));
        return null;
    }
    if (guildId) {
        const missing = missingBotPermissions(interaction, input.botPermissions);
        if (missing.length) {
            await (0, reply_1.safeReply)(interaction, messages.missingBotPermissions(missing));
            return null;
        }
    }
    const cooldown = (0, cooldowns_1.normalizeCooldown)(input.cooldown, rt.options.defaultCooldownMs);
    const key = (0, cooldowns_1.cooldownKey)(input.path, cooldown.scope, { userId: interaction.user.id, guildId, channelId: interaction.channelId });
    const wait = await rt.cooldowns.reserve(key, cooldown.ms, rt.options.now());
    if (wait !== null) {
        await (0, reply_1.safeReply)(interaction, messages.cooldown(input.label, wait));
        return null;
    }
    return {
        config,
        level,
        release: () => {
            void Promise.resolve(rt.cooldowns.release(key)).catch((err) => rt.options.logger.warn("Cooldown release failed:", err));
        },
    };
}
