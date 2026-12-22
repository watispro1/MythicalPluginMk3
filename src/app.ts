/**
 * The app: commands, context menus, components, events and config defined
 * directly on the framework, without a plugin wrapper. Internally the app is a
 * plugin named "app" (or app.name), so it gets the same checks, gates, config
 * and customIds as any plugin.
 */
import { DefinitionError } from "./errors";
import { FRAMEWORK_NAME } from "./meta";
import { definePlugin, isPlugin, type CommandDefinition, type ComponentDefinition, type ContextMenuDefinition, type MessageCommandDefinition, type Plugin, type PluginEvents } from "./types";
import type { ConfigSchema } from "./config/schema";

/** The plugin name the app uses when `app.name` is not set. */
export const APP_NAME = "app";

const APP = Symbol.for(`${FRAMEWORK_NAME}/app`);

export interface AppDefinition<S extends ConfigSchema = ConfigSchema> {
  /** Name used for config storage, logs and component customIds. Default "app". Can't clash with a plugin name. */
  readonly name?: string;
  /** Config for the app's handlers, typed into their contexts. */
  readonly config?: S;
  readonly commands?: readonly CommandDefinition<S>[];
  readonly messageCommands?: readonly MessageCommandDefinition<S>[];
  readonly contextMenus?: readonly ContextMenuDefinition<S>[];
  readonly components?: readonly ComponentDefinition<S>[];
  readonly events?: PluginEvents<S>;
}

/** Tags an app definition so `mythical validate` can find it. */
export function defineApp<S extends ConfigSchema = ConfigSchema>(app: AppDefinition<S>): AppDefinition<S> {
  if (typeof app !== "object" || app === null || Array.isArray(app)) throw new TypeError("defineApp needs an object");
  Object.defineProperty(app, APP, { value: true, enumerable: false, configurable: true });
  return app;
}

export function isAppDefinition(value: unknown): value is AppDefinition {
  return typeof value === "object" && value !== null && (value as Record<symbol, unknown>)[APP] === true;
}

/** The app as an internal plugin definition, without name-clash checks (used by the CLI validator too). */
export function appToPlugin(app: AppDefinition): Plugin {
  return definePlugin({
    name: app.name ?? APP_NAME,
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
export function buildAppPlugin(app: AppDefinition | undefined, plugins: readonly unknown[]): Plugin | null {
  if (app === undefined) return null;
  if (typeof app !== "object" || app === null || Array.isArray(app)) {
    throw new DefinitionError("Framework options are invalid", [{ path: "app", message: "must be an object of commands, messageCommands, components, contextMenus, events and config" }]);
  }
  if (Object.keys(app).length === 0) return null;
  const plugin = appToPlugin(app);
  if (plugins.some((p) => isPlugin(p) && p.name === plugin.name)) {
    throw new DefinitionError("Framework options are invalid", [
      { path: "app", message: `the name "${plugin.name}" is also used by a plugin; set app.name to another name` },
    ]);
  }
  return plugin;
}
