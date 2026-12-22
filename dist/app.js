"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.APP_NAME = void 0;
exports.defineApp = defineApp;
exports.isAppDefinition = isAppDefinition;
exports.appToPlugin = appToPlugin;
exports.buildAppPlugin = buildAppPlugin;
/**
 * The app: commands, context menus, components, events and config defined
 * directly on the framework, without a plugin wrapper. Internally the app is a
 * plugin named "app" (or app.name), so it gets the same checks, gates, config
 * and customIds as any plugin.
 */
const errors_1 = require("./errors");
const meta_1 = require("./meta");
const types_1 = require("./types");
/** The plugin name the app uses when `app.name` is not set. */
exports.APP_NAME = "app";
const APP = Symbol.for(`${meta_1.FRAMEWORK_NAME}/app`);
/** Tags an app definition so `mythical validate` can find it. */
function defineApp(app) {
    if (typeof app !== "object" || app === null || Array.isArray(app))
        throw new TypeError("defineApp needs an object");
    Object.defineProperty(app, APP, { value: true, enumerable: false, configurable: true });
    return app;
}
function isAppDefinition(value) {
    return typeof value === "object" && value !== null && value[APP] === true;
}
/** The app as an internal plugin definition, without name-clash checks (used by the CLI validator too). */
function appToPlugin(app) {
    return (0, types_1.definePlugin)({
        name: app.name ?? exports.APP_NAME,
        config: app.config,
        commands: app.commands,
        messageCommands: app.messageCommands,
        contextMenus: app.contextMenus,
        components: app.components,
        events: app.events,
    });
}
/**
 * The internal plugin for the `app` option, or null when there is none.
 * Throws DefinitionError for a bad shape or a name that a plugin also uses.
 */
function buildAppPlugin(app, plugins) {
    if (app === undefined)
        return null;
    if (typeof app !== "object" || app === null || Array.isArray(app)) {
        throw new errors_1.DefinitionError("Framework options are invalid", [{ path: "app", message: "must be an object of commands, messageCommands, components, contextMenus, events and config" }]);
    }
    if (Object.keys(app).length === 0)
        return null;
    const plugin = appToPlugin(app);
    if (plugins.some((p) => (0, types_1.isPlugin)(p) && p.name === plugin.name)) {
        throw new errors_1.DefinitionError("Framework options are invalid", [
            { path: "app", message: `the name "${plugin.name}" is also used by a plugin; set app.name to another name` },
        ]);
    }
    return plugin;
}
