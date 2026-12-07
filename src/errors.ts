import { FRAMEWORK_NAME } from "./meta";

/** One problem found while checking a plugin, an option or a config value. */
export interface Issue {
  /** Where the problem is, e.g. "plugin info > command ping > cooldown". */
  readonly path: string;
  readonly message: string;
}

export function formatIssues(issues: readonly Issue[]): string {
  return issues.map((issue) => `  - ${issue.path}: ${issue.message}`).join("\n");
}

/** Structured error codes emitted by FrameworkError subclasses. */
export const ERROR_CODES = {
  invalidDefinition: "invalid_definition",
  invalidConfig: "invalid_config",
  lifecycleFailed: "lifecycle_failed",
  unknownCommand: "unknown_command",
  unknownComponent: "unknown_component",
  unknownPlugin: "unknown_plugin",
  pluginInUse: "plugin_in_use",
  dependencyDisabled: "dependency_disabled",
} as const;

export type FrameworkErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

/** Base class for every error the framework throws on purpose. */
export class FrameworkError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`[${FRAMEWORK_NAME}] ${message}`);
    this.name = "FrameworkError";
    this.code = code;
  }
}

/** Thrown when plugin definitions or framework options are invalid. Lists every problem at once. */
export class DefinitionError extends FrameworkError {
  readonly issues: readonly Issue[];

  constructor(summary: string, issues: readonly Issue[]) {
    super("invalid_definition", `${summary} (${issues.length} problem${issues.length === 1 ? "" : "s"}):\n${formatIssues(issues)}`);
    this.name = "DefinitionError";
    this.issues = issues;
  }
}

/** Thrown when a config update does not match the plugin's schema. Nothing is saved. */
export class ConfigValidationError extends FrameworkError {
  readonly issues: readonly Issue[];

  constructor(plugin: string, issues: readonly Issue[]) {
    super("invalid_config", `Config for plugin "${plugin}" was rejected:\n${formatIssues(issues)}`);
    this.name = "ConfigValidationError";
    this.issues = issues;
  }
}

/** Thrown when one or more lifecycle hooks fail. Every failing plugin is listed. */
export class LifecycleError extends FrameworkError {
  readonly failures: ReadonlyArray<{ plugin: string; error: unknown }>;

  constructor(stage: string, failures: ReadonlyArray<{ plugin: string; error: unknown }>) {
    const lines = failures.map((f) => `  - ${f.plugin}: ${f.error instanceof Error ? f.error.message : String(f.error)}`);
    super("lifecycle_failed", `${stage} failed for ${failures.length} plugin(s):\n${lines.join("\n")}`);
    this.name = "LifecycleError";
    this.failures = failures;
  }
}
