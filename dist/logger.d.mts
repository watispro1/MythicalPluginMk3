import type { FrameworkLogger } from "./types.mjs";
/**
 * A logger for one plugin. A host logger with `child()` (pino, winston) gets
 * `child({ plugin: name })`, so structured logs carry the plugin as a field;
 * any other logger gets "[name] " in front of each message.
 */
export declare function createScopedLogger(logger: FrameworkLogger, scope: string): FrameworkLogger;
