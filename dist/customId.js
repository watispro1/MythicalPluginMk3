"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CUSTOM_ID_MAX = void 0;
exports.isValidPrefix = isValidPrefix;
exports.encodeCustomId = encodeCustomId;
exports.parseCustomId = parseCustomId;
/**
 * Versioned customIds: `prefix:plugin:handler:v2:arg1:arg2`.
 *
 * Buttons stay on messages for months, so a handler that changes the meaning
 * of its arguments bumps its version and lists the versions it still accepts.
 * The router can then tell an old button from a broken one.
 */
const errors_1 = require("./errors");
/** Discord's limit for a component customId. */
exports.CUSTOM_ID_MAX = 100;
const SEP = ":";
const NAME = /^[a-z0-9-]{1,32}$/;
const PREFIX = /^[a-z0-9-]{1,16}$/;
function escapeArg(arg) {
    return arg.replace(/%/g, "%25").replace(/:/g, "%3A");
}
function unescapeArg(arg) {
    return arg.replace(/%3A/gi, ":").replace(/%25/g, "%");
}
function isValidPrefix(prefix) {
    return PREFIX.test(prefix);
}
function encodeCustomId(prefix, plugin, handler, version, args = []) {
    if (!PREFIX.test(prefix) || !NAME.test(plugin) || !NAME.test(handler)) {
        throw new errors_1.FrameworkError("invalid_custom_id", `Bad customId part in ${prefix}/${plugin}/${handler}`);
    }
    if (!Number.isInteger(version) || version < 1)
        throw new errors_1.FrameworkError("invalid_custom_id", `Bad customId version ${version} for ${plugin}/${handler}`);
    const id = [prefix, plugin, handler, `v${version}`, ...args.map(escapeArg)].join(SEP);
    if (id.length > exports.CUSTOM_ID_MAX) {
        throw new errors_1.FrameworkError("custom_id_too_long", `customId for ${plugin}/${handler} is ${id.length} characters; Discord allows ${exports.CUSTOM_ID_MAX}`);
    }
    return id;
}
/** The parts of a framework customId, or null when it isn't one (wrong prefix or malformed). */
function parseCustomId(prefix, customId) {
    if (!customId.startsWith(`${prefix}${SEP}`))
        return null;
    const [, plugin, handler, versionPart, ...rest] = customId.split(SEP);
    if (!plugin || !handler || !versionPart || !NAME.test(plugin) || !NAME.test(handler))
        return null;
    const match = /^v(\d{1,4})$/.exec(versionPart);
    if (!match?.[1])
        return null;
    const version = Number(match[1]);
    if (version < 1)
        return null;
    return { plugin, handler, version, args: rest.map(unescapeArg) };
}
