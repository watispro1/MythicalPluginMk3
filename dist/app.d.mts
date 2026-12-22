import { type CommandDefinition, type ComponentDefinition, type ContextMenuDefinition, type MessageCommandDefinition, type Plugin, type PluginEvents } from "./types.mjs";
import type { ConfigSchema } from "./config/schema.mjs";
/** The plugin name the app uses when `app.name` is not set. */
export declare const APP_NAME = "app";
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
export declare function defineApp<S extends ConfigSchema = ConfigSchema>(app: AppDefinition<S>): AppDefinition<S>;
export declare function isAppDefinition(value: unknown): value is AppDefinition;
/** The app as an internal plugin definition, without name-clash checks (used by the CLI validator too). */
export declare function appToPlugin(app: AppDefinition): Plugin;
/**
 * The internal plugin for the `app` option, or null when there is none.
 * Throws DefinitionError for a bad shape or a name that a plugin also uses.
 */
export declare function buildAppPlugin(app: AppDefinition | undefined, plugins: readonly unknown[]): Plugin | null;
