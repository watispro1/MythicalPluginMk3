/** How the framework handles a failing handler: counting, logging, the hooks, and the member's error reply. */
import type { Issue } from "../errors";
import { safeReply, type Repliable } from "../reply";
import type { LifecycleContext, Plugin } from "../types";
import type { ResolvedOptions } from "./options";
import type { Scopes } from "./scope";

/** Call a hook that may throw or reject without letting it escape; its failure is logged. */
export function callSafely(options: ResolvedOptions, label: string, call: () => unknown): void {
  const failed = (hookError: unknown): void => options.logger.error(`${label} failed:`, hookError);
  try {
    const result = call();
    if (result instanceof Promise) result.catch(failed);
  } catch (hookError) {
    failed(hookError);
  }
}

/** Counts a plugin handler failure, logs it when asked, and calls the plugin's onError hook. */
export function reportPluginError(
  options: ResolvedOptions,
  scopes: Scopes,
  plugin: Plugin,
  error: unknown,
  where: string,
  log: boolean,
  ctx: () => LifecycleContext,
): void {
  const scope = scopes.get(plugin.name);
  scope.errors++;
  scope.lastError = { where, message: error instanceof Error ? error.message : String(error), at: new Date().toISOString() };
  if (log) options.logger.error(`Plugin ${plugin.name} failed handling ${where.replace(/^event /, "")}:`, error);
  const def = plugin.definition;
  if (def.onError) callSafely(options, `Plugin ${plugin.name}'s onError hook`, () => def.onError?.(ctx(), error, { where }));
}

/** Runs a dispatch; an error is logged with a new error id, handed to the host's onError, and the member is told the id. */
export async function answerFailures(options: ResolvedOptions, interaction: Repliable, where: string, run: () => Promise<boolean>): Promise<boolean> {
  try {
    return await run();
  } catch (error) {
    const errorId = options.newErrorId();
    options.logger.error(`[${errorId}] ${where} failed:`, error);
    const hook = options.onError;
    if (hook) callSafely(options, `[${errorId}] onError hook`, () => hook(error, { errorId, where }));
    await safeReply(interaction, options.messages.failed(errorId));
    return true;
  }
}

/** The plugin's validateConfig result as a list of issues. */
export function crossFieldIssues(plugin: Plugin, values: Readonly<Record<string, unknown>>): readonly Issue[] {
  const result: unknown = plugin.definition.validateConfig?.(values);
  if (result === undefined || result === null || result === "") return [];
  if (typeof result === "string") return [{ path: "(config)", message: result }];
  return Array.isArray(result) ? (result as Issue[]) : [];
}
