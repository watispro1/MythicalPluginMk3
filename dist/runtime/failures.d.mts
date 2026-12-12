/** How the framework handles a failing handler: counting, logging, the hooks, and the member's error reply. */
import type { Issue } from "../errors.mjs";
import { type Repliable } from "../reply.mjs";
import type { LifecycleContext, Plugin } from "../types.mjs";
import type { ResolvedOptions } from "./options.mjs";
import type { Scopes } from "./scope.mjs";
/** Call a hook that may throw or reject without letting it escape; its failure is logged. */
export declare function callSafely(options: ResolvedOptions, label: string, call: () => unknown): void;
/** Counts a plugin handler failure, logs it when asked, and calls the plugin's onError hook. */
export declare function reportPluginError(options: ResolvedOptions, scopes: Scopes, plugin: Plugin, error: unknown, where: string, log: boolean, ctx: () => LifecycleContext): void;
/** Runs a dispatch; an error is logged with a new error id, handed to the host's onError, and the member is told the id. */
export declare function answerFailures(options: ResolvedOptions, interaction: Repliable, where: string, run: () => Promise<boolean>): Promise<boolean>;
/** The plugin's validateConfig result as a list of issues. */
export declare function crossFieldIssues(plugin: Plugin, values: Readonly<Record<string, unknown>>): readonly Issue[];
