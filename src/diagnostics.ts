import { FRAMEWORK_NAME, FRAMEWORK_VERSION } from "./meta";
import { LifecycleError } from "./errors";
import type { PluginRegistry } from "./registry";

type CommandList = ReturnType<PluginRegistry["allCommands"]>;

export interface LifecycleFailureRecord {
  readonly stage: string;
  readonly plugin: string;
  readonly message: string;
  readonly at: string;
}

export interface FrameworkDiagnostics {
  readonly name: string;
  readonly version: string;
  readonly attached: boolean;
  readonly plugins: readonly string[];
  readonly disabledPlugins: readonly string[];
  readonly commandCount: number;
  /** Text (prefix) commands across all plugins and the app. */
  readonly messageCommandCount: number;
  /** Plugins that are on bot-wide. */
  readonly enabledPlugins: readonly string[];
  readonly componentCount: number;
  /** Guild/plugin entries in the config cache. */
  readonly configCacheSize: number;
  /** Command, component and plugin cooldowns being tracked in memory. */
  readonly activeCooldowns: number;
  readonly recentLifecycleFailures: readonly LifecycleFailureRecord[];
  /** Each plugin's lifecycle status (registered, loaded, failed, unloaded). */
  readonly pluginStatus: Readonly<Record<string, string>>;
}

export function buildDiagnostics(input: {
  attached: boolean;
  registry: PluginRegistry;
  disabled: ReadonlySet<string>;
  recentLifecycleFailures: readonly LifecycleFailureRecord[];
  configCacheSize?: number;
  activeCooldowns?: number;
  pluginStatus?: Readonly<Record<string, string>>;
}): FrameworkDiagnostics {
  return {
    name: FRAMEWORK_NAME,
    version: FRAMEWORK_VERSION,
    attached: input.attached,
    plugins: input.registry.plugins.map((p) => p.name),
    disabledPlugins: [...input.disabled],
    commandCount: input.registry.allCommands().length,
    messageCommandCount: input.registry.allMessageCommands().length,
    enabledPlugins: input.registry.plugins.filter((p) => !input.disabled.has(p.name)).map((p) => p.name),
    componentCount: input.registry.allComponents().length,
    configCacheSize: input.configCacheSize ?? 0,
    activeCooldowns: input.activeCooldowns ?? 0,
    recentLifecycleFailures: [...input.recentLifecycleFailures],
    pluginStatus: { ...(input.pluginStatus ?? Object.fromEntries(input.registry.plugins.map((p) => [p.name, "registered"]))) },
  };
}

/** Group all registered plugin commands by `command.meta.category` or `plugin.meta.category` (default "general"). */
export function groupCommandsByCategory(registry: PluginRegistry): Record<string, CommandList> {
  const groups: Record<string, CommandList[number][]> = {};
  for (const entry of registry.allCommands()) {
    const raw = entry.command.meta?.category ?? entry.plugin.definition.meta?.category;
    const cat = typeof raw === "string" && raw.trim() ? raw.trim() : "general";
    (groups[cat] ??= []).push(entry);
  }
  return groups;
}

export function recordLifecycleFailure(list: LifecycleFailureRecord[], stage: string, error: unknown): void {
  if (!(error instanceof LifecycleError)) return;
  const at = new Date().toISOString();
  for (const f of error.failures) {
    list.push({ stage, plugin: f.plugin, message: f.error instanceof Error ? f.error.message : String(f.error), at });
  }
  if (list.length > 20) list.splice(0, list.length - 20);
}
