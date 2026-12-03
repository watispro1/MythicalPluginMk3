"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pluginSwitchSchema = exports.PLUGINS_STORE_KEY = void 0;
exports.effectiveConfig = effectiveConfig;
exports.disabledInGuild = disabledInGuild;
/**
 * What a plugin sees of a guild beyond its raw stored config: the host's
 * override hook applied on top of it, and whether the guild turned the plugin
 * off.
 */
const resolve_1 = require("../config/resolve");
const schema_1 = require("../config/schema");
const validate_1 = require("../validate");
/** The store key per-guild plugin switches are saved under. Plugin names can't start with "_", so it never clashes. */
exports.PLUGINS_STORE_KEY = "_plugins";
/** Per-guild switches: the plugins a guild turned off. */
exports.pluginSwitchSchema = {
    disabled: schema_1.field.list(schema_1.field.string("plugin", { pattern: validate_1.PLUGIN_NAME }), [], { max: 200 }),
};
/** A guild's config for a plugin with the override hook applied. DMs get the defaults and skip the hook. */
async function effectiveConfig(rt, plugin, guildId) {
    const schema = plugin.definition.config ?? {};
    const stored = await rt.config.get(guildId, plugin.name, schema);
    const hook = rt.options.overrideConfig;
    if (!hook || guildId === null)
        return stored;
    const patch = await hook({ guildId, plugin: plugin.name, values: stored.values });
    if (!patch)
        return stored;
    const checked = (0, resolve_1.checkPatch)(schema, patch);
    const issues = checked.issues.map((issue) => ({ path: issue.path, message: `override ignored: ${issue.message}` }));
    if (issues.length)
        rt.options.logger.warn(`overrideConfig returned values plugin ${plugin.name} can't use in guild ${guildId}; they were ignored.`, issues);
    return {
        values: Object.freeze({ ...stored.values, ...checked.values }),
        issues: [...stored.issues, ...issues],
    };
}
/** True when the guild turned the plugin off. Plugins with canDisable: false are never off. */
async function disabledInGuild(rt, plugin, guildId) {
    if (guildId === null || plugin.definition.canDisable === false)
        return false;
    const switches = await rt.config.get(guildId, exports.PLUGINS_STORE_KEY, exports.pluginSwitchSchema);
    return switches.values.disabled.includes(plugin.name);
}
