"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.callSafely = callSafely;
exports.reportPluginError = reportPluginError;
exports.answerFailures = answerFailures;
exports.crossFieldIssues = crossFieldIssues;
const reply_1 = require("../reply");
/** Call a hook that may throw or reject without letting it escape; its failure is logged. */
function callSafely(options, label, call) {
    const failed = (hookError) => options.logger.error(`${label} failed:`, hookError);
    try {
        const result = call();
        if (result instanceof Promise)
            result.catch(failed);
    }
    catch (hookError) {
        failed(hookError);
    }
}
/** Counts a plugin handler failure, logs it when asked, and calls the plugin's onError hook. */
function reportPluginError(options, scopes, plugin, error, where, log, ctx) {
    const scope = scopes.get(plugin.name);
    scope.errors++;
    scope.lastError = { where, message: error instanceof Error ? error.message : String(error), at: new Date().toISOString() };
    if (log)
        options.logger.error(`Plugin ${plugin.name} failed handling ${where.replace(/^event /, "")}:`, error);
    const def = plugin.definition;
    if (def.onError)
        callSafely(options, `Plugin ${plugin.name}'s onError hook`, () => def.onError?.(ctx(), error, { where }));
}
/** Runs a dispatch; an error is logged with a new error id, handed to the host's onError, and the member is told the id. */
async function answerFailures(options, interaction, where, run) {
    try {
        return await run();
    }
    catch (error) {
        const errorId = options.newErrorId();
        options.logger.error(`[${errorId}] ${where} failed:`, error);
        const hook = options.onError;
        if (hook)
            callSafely(options, `[${errorId}] onError hook`, () => hook(error, { errorId, where }));
        await (0, reply_1.safeReply)(interaction, options.messages.failed(errorId));
        return true;
    }
}
/** The plugin's validateConfig result as a list of issues. */
function crossFieldIssues(plugin, values) {
    const result = plugin.definition.validateConfig?.(values);
    if (result === undefined || result === null || result === "")
        return [];
    if (typeof result === "string")
        return [{ path: "(config)", message: result }];
    return Array.isArray(result) ? result : [];
}
