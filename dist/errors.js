"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LifecycleError = exports.ConfigValidationError = exports.DefinitionError = exports.FrameworkError = void 0;
exports.formatIssues = formatIssues;
const meta_1 = require("./meta");
function formatIssues(issues) {
    return issues.map((issue) => `  - ${issue.path}: ${issue.message}`).join("\n");
}
/** Base class for every error the framework throws on purpose. */
class FrameworkError extends Error {
    code;
    constructor(code, message) {
        super(`[${meta_1.FRAMEWORK_NAME}] ${message}`);
        this.name = "FrameworkError";
        this.code = code;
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
        super("lifecycle_failed", `${stage} failed for ${failures.length} plugin(s):\n${lines.join("\n")}`);
        this.name = "LifecycleError";
        this.failures = failures;
    }
}
exports.LifecycleError = LifecycleError;
