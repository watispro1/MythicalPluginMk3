/** One problem found while checking a plugin, an option or a config value. */
export interface Issue {
    /** Where the problem is, e.g. "plugin info > command ping > cooldown". */
    readonly path: string;
    readonly message: string;
}
export declare function formatIssues(issues: readonly Issue[]): string;
/** Base class for every error the framework throws on purpose. */
export declare class FrameworkError extends Error {
    readonly code: string;
    constructor(code: string, message: string);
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
