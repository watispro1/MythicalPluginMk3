import type { FrameworkLogger } from "./types";

/** A logger with a `child()` method, like pino or winston. */
interface ChildLogger extends FrameworkLogger {
  child(bindings: Record<string, unknown>): FrameworkLogger;
}

function hasChild(logger: FrameworkLogger): logger is ChildLogger {
  return typeof (logger as Partial<ChildLogger>).child === "function";
}

/**
 * A logger for one plugin. A host logger with `child()` (pino, winston) gets
 * `child({ plugin: name })`, so structured logs carry the plugin as a field;
 * any other logger gets "[name] " in front of each message.
 */
export function createScopedLogger(logger: FrameworkLogger, scope: string): FrameworkLogger {
  if (hasChild(logger)) {
    try {
      const child = logger.child({ plugin: scope });
      if (child && typeof child.info === "function") return child;
    } catch {
      // Fall back to prefixing.
    }
  }
  const prefix = `[${scope}] `;
  const text = (message: string): string => (typeof message === "string" ? prefix + message : message);
  return Object.freeze({
    debug: (message: string, ...args: unknown[]) => logger.debug(text(message), ...args),
    info: (message: string, ...args: unknown[]) => logger.info(text(message), ...args),
    warn: (message: string, ...args: unknown[]) => logger.warn(text(message), ...args),
    error: (message: string, ...args: unknown[]) => logger.error(text(message), ...args),
  });
}
