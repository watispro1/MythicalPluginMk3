"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createScopedLogger = createScopedLogger;
function hasChild(logger) {
    return typeof logger.child === "function";
}
/**
 * A logger for one plugin. A host logger with `child()` (pino, winston) gets
 * `child({ plugin: name })`, so structured logs carry the plugin as a field;
 * any other logger gets "[name] " in front of each message.
 */
function createScopedLogger(logger, scope) {
    if (hasChild(logger)) {
        try {
            const child = logger.child({ plugin: scope });
            if (child && typeof child.info === "function")
                return child;
        }
        catch {
            // Fall back to prefixing.
        }
    }
    const prefix = `[${scope}] `;
    const text = (message) => (typeof message === "string" ? prefix + message : message);
    return Object.freeze({
        debug: (message, ...args) => logger.debug(text(message), ...args),
        info: (message, ...args) => logger.info(text(message), ...args),
        warn: (message, ...args) => logger.warn(text(message), ...args),
        error: (message, ...args) => logger.error(text(message), ...args),
    });
}
