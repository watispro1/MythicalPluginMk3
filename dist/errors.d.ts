/** One problem found while checking a plugin, an option or a config value. */
export interface Issue {
    /** Where the problem is, e.g. "plugin info > command ping > cooldown". */
    readonly path: string;
    readonly message: string;
}
export declare function formatIssues(issues: readonly Issue[]): string;
/** Structured error codes emitted by FrameworkError subclasses. */
export declare const ERROR_CODES: {
    readonly invalidDefinition: "invalid_definition";
    readonly invalidConfig: "invalid_config";
    readonly lifecycleFailed: "lifecycle_failed";
    readonly unknownCommand: "unknown_command";
    readonly unknownComponent: "unknown_component";
    readonly unknownPlugin: "unknown_plugin";
    readonly pluginInUse: "plugin_in_use";
    readonly pluginExists: "plugin_exists";
    readonly dependencyDisabled: "dependency_disabled";
    readonly dependencyFailed: "dependency_failed";
    readonly cannotDisable: "cannot_disable";
    readonly alreadyAttached: "already_attached";
    readonly invalidCustomId: "invalid_custom_id";
    readonly customIdTooLong: "custom_id_too_long";
    readonly tooManyCommands: "too_many_commands";
    readonly serviceUnavailable: "service_unavailable";
    readonly guildOnly: "guild_only";
};
export type FrameworkErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
/** Base class for every error the framework throws on purpose. */
export declare class FrameworkError extends Error {
    /** One of ERROR_CODES; typed as string so codes added later don't break exhaustive checks. */
    readonly code: string;
    constructor(code: string, message: string, options?: {
        readonly cause?: unknown;
    });
    /** A plain object for structured loggers (Error fields don't survive JSON.stringify). */
    toJSON(): {
        name: string;
        code: string;
        message: string;
    };
}
/** Thrown when plugin definitions or framework options are invalid. Lists every problem at once. */
export declare class DefinitionError extends FrameworkError {
    readonly issues: readonly Issue[];
    constructor(summary: string, issues: readonly Issue[]);
}
/** Thrown when a config update does not match the plugin's schema. Nothing is saved. */
export declare class ConfigValidationError extends FrameworkError {
    readonly issues: readonly Issue[];
    constructor(plugin: string, issues: readonly Issue[]);
}
/** Thrown when one or more lifecycle hooks fail. Every failing plugin is listed. */
export declare class LifecycleError extends FrameworkError {
    readonly failures: ReadonlyArray<{
        plugin: string;
        error: unknown;
    }>;
    constructor(stage: string, failures: ReadonlyArray<{
        plugin: string;
        error: unknown;
    }>);
}
