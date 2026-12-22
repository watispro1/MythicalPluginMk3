"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LifecycleError = exports.ConfigValidationError = exports.DefinitionError = exports.FrameworkError = exports.ERROR_CODES = void 0;
exports.formatIssues = formatIssues;
const meta_1 = require("./meta");
function formatIssues(issues) {
    return issues.map((issue) => `  - ${issue.path}: ${issue.message}`).join("\n");
}
/** Structured error codes emitted by FrameworkError subclasses. */
exports.ERROR_CODES = {
    invalidDefinition: "invalid_definition",
    invalidConfig: "invalid_config",
    lifecycleFailed: "lifecycle_failed",
    unknownCommand: "unknown_command",
    unknownComponent: "unknown_component",
    unknownPlugin: "unknown_plugin",
    pluginInUse: "plugin_in_use",
    pluginExists: "plugin_exists",
    dependencyDisabled: "dependency_disabled",
    dependencyFailed: "dependency_failed",
    cannotDisable: "cannot_disable",
    alreadyAttached: "already_attached",
    invalidCustomId: "invalid_custom_id",
    customIdTooLong: "custom_id_too_long",
    tooManyCommands: "too_many_commands",
    serviceUnavailable: "service_unavailable",
    guildOnly: "guild_only",
};
/** Base class for every error the framework throws on purpose. */
class FrameworkError extends Error {
    /** One of ERROR_CODES; typed as string so codes added later don't break exhaustive checks. */
    code;
    constructor(code, message, options) {
        super(`[${meta_1.FRAMEWORK_NAME}] ${message}`, options?.cause === undefined ? undefined : { cause: options.cause });
        this.name = "FrameworkError";
        this.code = code;
    }
    /** A plain object for structured loggers (Error fields don't survive JSON.stringify). */
    toJSON() {
        return { name: this.name, code: this.code, message: this.message };
    }
}
exports.FrameworkError = FrameworkError;
/** Thrown when plugin definitions or framework options are invalid. Lists every problem at once. */
class DefinitionError extends FrameworkError {
    issues;
    constructor(summary, issues) {
        super("invalid_definition", `${summary} (${issues.length} problem${issues.length === 1 ? "" : "s"}):\n${formatIssues(issues)}`);
        this.name = "DefinitionError";
        this.issues = issues;
    }
}
exports.DefinitionError = DefinitionError;
/** Thrown when a config update does not match the plugin's schema. Nothing is saved. */
class ConfigValidationError extends FrameworkError {
    issues;
    constructor(plugin, issues) {
        super("invalid_config", `Config for plugin "${plugin}" was rejected:\n${formatIssues(issues)}`);
        this.name = "ConfigValidationError";
        this.issues = issues;
    }
}
exports.ConfigValidationError = ConfigValidationError;
/** Thrown when one or more lifecycle hooks fail. Every failing plugin is listed. */
class LifecycleError extends FrameworkError {
    failures;
    constructor(stage, failures) {
        const lines = failures.map((f) => `  - ${f.plugin}: ${f.error instanceof Error ? f.error.message : String(f.error)}`);
        super("lifecycle_failed", `${stage} failed for ${failures.length} plugin(s):\n${lines.join("\n")}`, { cause: failures[0]?.error });
        this.name = "LifecycleError";
        this.failures = failures;
    }
}
exports.LifecycleError = LifecycleError;
