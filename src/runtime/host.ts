/**
 * The plugin side of a Framework: which plugins are registered, their
 * lifecycle status, their listeners and scoped resources, and the operations
 * that change them (load, ready, unload, enable, disable, and the hot ones:
 * loadPlugin, unloadPlugin, reloadPlugin). Lifecycle operations run one at a
 * time, so two of them can never interleave; a hook that calls another
 * operation (onLoad turning a plugin off, say) runs it straight away.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { Client } from "discord.js";
import { FrameworkError, LifecycleError } from "../errors";
import { recordLifecycleFailure, type LifecycleFailureRecord } from "../diagnostics";
import { withDependents } from "../dependencies";
import { PluginEventBus } from "../events";
import { PluginRegistry } from "../registry";
import { buildCommand, buildContextMenu, commandPayloadHash } from "../registration";
import { isPlugin, type Plugin } from "../types";
import { eventContext, lifecycleContext, type ContextRuntime } from "./contexts";
import { runStage } from "./lifecycle";
import { Scopes } from "./scope";

/**
 * registered: not loaded yet. loaded: onLoad succeeded. failed: onLoad threw
 * (or a dependency failed); its listeners are off until a later load works.
 * unloaded: unload() ran.
 */
export type PluginStatus = "registered" | "loaded" | "failed" | "unloaded";

/** What loadPlugin, unloadPlugin and reloadPlugin did. */
export interface HotSwapResult {
  /** The plugins whose lifecycle ran, in the order they were brought back up (or taken down, for unloadPlugin). */
  readonly plugins: readonly string[];
  /** True when commandPayloads() changed, so the host should register commands again. */
  readonly commandsChanged: boolean;
}

export interface HostRuntime extends ContextRuntime {
  readonly options: ContextRuntime["options"] & { readonly drainTimeoutMs: number; readonly reservedCommands: readonly string[] };
  removePluginMetrics?(name: string): void;
}

type Failure = { plugin: string; error: unknown };

export class PluginHost {
  registry: PluginRegistry;
  readonly disabled: Set<string>;
  readonly scopes: Scopes;
  readonly eventBus = new PluginEventBus();
  readonly lifecycleFailures: LifecycleFailureRecord[] = [];
  client: Client | null = null;
  attached = false;
  readyClient: Client | null = null;
  private loadCalled = false;
  private readonly status = new Map<string, PluginStatus>();
  private readonly services = new Map<string, unknown>();
  private queue: Promise<unknown> = Promise.resolve();
  private readonly inside = new AsyncLocalStorage<true>();

  constructor(
    private readonly rt: HostRuntime,
    plugins: readonly unknown[],
    disabled: readonly string[],
    report: (plugin: Plugin, error: unknown, where: string) => void,
  ) {
    this.registry = new PluginRegistry(plugins, { reservedCommands: rt.options.reservedCommands });
    this.disabled = new Set(disabled);
    this.scopes = new Scopes({ report });
    for (const p of this.registry.plugins) this.status.set(p.name, "registered");
  }

  statusOf(name: string): PluginStatus {
    return this.status.get(name) ?? "registered";
  }

  /** Service exposed by `name` via provides(), or undefined when not loaded, disabled or unset. */
  serviceOf(name: string): unknown {
    if (this.disabled.has(name) || this.statusOf(name) !== "loaded") return undefined;
    return this.services.get(name);
  }

  /** Whether a plugin's listeners belong on the client now. */
  isActive(name: string): boolean {
    return this.attached && !this.disabled.has(name) && this.statusOf(name) !== "failed";
  }

  /** Whether a plugin's inter-plugin event subscriptions should receive events. */
  canReceiveEvents(name: string): boolean {
    return !this.disabled.has(name) && this.statusOf(name) !== "failed" && this.statusOf(name) !== "unloaded";
  }

  /** Runs lifecycle operations one at a time; an operation started from inside one runs at once. */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    if (this.inside.getStore()) return fn();
    const run = this.queue.catch(() => undefined).then(() => this.inside.run(true, fn));
    this.queue = run.catch(() => undefined);
    return run;
  }

  attachAll(client: Client): void {
    this.attached = true;
    this.client = client;
    for (const p of this.registry.plugins) this.attachOne(p);
  }

  attachOne(plugin: Plugin): void {
    const client = this.client;
    if (!client || !this.isActive(plugin.name)) return;
    this.scopes.attach(plugin, client, () => eventContext(this.rt, plugin, client));
  }

  detachOne(name: string): void {
    this.scopes.detach((p) => p === name);
  }

  async load(): Promise<void> {
    this.loadCalled = true;
    await this.exclusive(() => this.tracked("onLoad", () => this.loadStage(this.registry.plugins.filter((p) => this.statusOf(p.name) !== "loaded"))));
  }

  async ready(client: Client): Promise<void> {
    await this.exclusive(async () => {
      this.readyClient = client;
      if (!this.attached) this.client = client;
      await this.tracked("onReady", () => this.readyStage(this.registry.plugins));
    });
  }

  async unload(): Promise<void> {
    await this.exclusive(async () => {
      this.scopes.detach(() => true);
      this.attached = false;
      this.readyClient = null;
      await this.drain();
      await this.tracked("onUnload", () => this.unloadStage([...this.registry.plugins]));
    });
  }

  async disable(plugin: Plugin): Promise<boolean> {
    return this.exclusive(async () => {
      if (this.disabled.has(plugin.name)) return false;
      const users = this.registry.dependents(plugin.name).filter((d) => !this.disabled.has(d));
      if (users.length) throw new FrameworkError("plugin_in_use", `Plugin ${plugin.name} can't be turned off while ${users.join(", ")} depend${users.length === 1 ? "s" : ""} on it`);
      this.disabled.add(plugin.name);
      this.detachOne(plugin.name);
      await runStage([plugin], "onDisable", (p) => p.definition.onDisable?.(lifecycleContext(this.rt, p)), { skipDependents: false });
      return true;
    });
  }

  async enable(plugin: Plugin): Promise<boolean> {
    return this.exclusive(async () => {
      if (!this.disabled.has(plugin.name)) return false;
      const off = this.registry.dependencies(plugin.name).filter((d) => this.disabled.has(d));
      if (off.length) throw new FrameworkError("dependency_disabled", `Plugin ${plugin.name} needs ${off.join(", ")}, which ${off.length === 1 ? "is" : "are"} turned off`);
      this.disabled.delete(plugin.name);
      this.attachOne(plugin);
      await runStage([plugin], "onEnable", (p) => p.definition.onEnable?.(lifecycleContext(this.rt, p)), { skipDependents: false });
      return true;
    });
  }

  /** Adds a plugin while the bot runs: it loads (and gets ready) if the framework already did, and its listeners go on. */
  async add(plugin: unknown): Promise<HotSwapResult> {
    return this.exclusive(async () => {
      const name = isPlugin(plugin) ? plugin.name : "";
      if (name && this.registry.get(name)) throw new FrameworkError("plugin_exists", `A plugin named ${name} is already loaded; use reloadPlugin() to replace it`);
      const before = this.payloadHash();
      const next = new PluginRegistry([...this.registry.plugins, plugin], { reservedCommands: this.rt.options.reservedCommands });
      const added = next.get(name)!;
      const off = next.dependencies(name).filter((d) => this.disabled.has(d));
      if (off.length) throw new FrameworkError("dependency_disabled", `Plugin ${name} needs ${off.join(", ")}, which ${off.length === 1 ? "is" : "are"} turned off`);
      this.registry = next;
      this.status.set(name, "registered");
      await this.tracked("loadPlugin", () => this.bringUp([added]));
      return { plugins: [name], commandsChanged: before !== this.payloadHash() };
    });
  }

  /** Removes a plugin while the bot runs: listeners off, handlers drained, onUnload, scoped resources released. */
  async remove(plugin: Plugin): Promise<HotSwapResult> {
    return this.exclusive(async () => {
      const users = this.registry.dependents(plugin.name);
      if (users.length) throw new FrameworkError("plugin_in_use", `Plugin ${plugin.name} can't be unloaded while ${users.join(", ")} depend${users.length === 1 ? "s" : ""} on it`);
      const before = this.payloadHash();
      const failures = await this.takeDown([plugin]);
      this.registry = new PluginRegistry(this.registry.plugins.filter((p) => p !== plugin), { reservedCommands: this.rt.options.reservedCommands });
      this.disabled.delete(plugin.name);
      this.status.delete(plugin.name);
      this.services.delete(plugin.name);
      this.eventBus.removePlugin(plugin.name);
      this.scopes.forget(plugin.name);
      this.rt.removePluginMetrics?.(plugin.name);
      await this.rt.cooldowns.clear?.(`${plugin.name}#`);
      if (failures.length) this.fail("unloadPlugin", failures);
      return { plugins: [plugin.name], commandsChanged: before !== this.payloadHash() };
    });
  }

  /**
   * Replaces a plugin (or restarts it, without a replacement) while the bot
   * runs. Plugins that depend on it are taken down first and brought back up
   * after it, so they never see it half-loaded. The new definition is checked
   * before anything is torn down: a DefinitionError leaves everything running.
   */
  async reload(current: Plugin, replacement?: unknown): Promise<HotSwapResult> {
    return this.exclusive(async () => {
      const next = replacement ?? current;
      if (isPlugin(next) && next.name !== current.name) throw new FrameworkError("invalid_definition", `reloadPlugin(${current.name}) was given plugin ${next.name}; use unloadPlugin() and loadPlugin() to rename`);
      const list = this.registry.plugins.map((p) => (p === current ? next : p));
      const registry = new PluginRegistry(list, { reservedCommands: this.rt.options.reservedCommands });
      if (!this.disabled.has(current.name)) {
        const off = registry.dependencies(current.name).filter((d) => this.disabled.has(d));
        if (off.length) throw new FrameworkError("dependency_disabled", `Plugin ${current.name} would need ${off.join(", ")}, which ${off.length === 1 ? "is" : "are"} turned off`);
      }
      const before = this.payloadHash();
      const affected = withDependents(this.registry.plugins, current.name);
      const failures = await this.takeDown(affected);
      this.registry = registry;
      const names = new Set(affected.map((p) => p.name));
      const fresh = registry.plugins.filter((p) => names.has(p.name));
      try {
        await this.bringUp(fresh);
      } catch (error) {
        failures.push(...(error instanceof LifecycleError ? error.failures : [{ plugin: current.name, error }]));
      }
      if (failures.length) this.fail("reloadPlugin", failures);
      return { plugins: fresh.map((p) => p.name), commandsChanged: before !== this.payloadHash() };
    });
  }

  /** Waits for running handlers of the plugins (all when omitted), up to drainTimeoutMs. */
  async drain(names?: readonly string[]): Promise<void> {
    const idle = await this.scopes.idle(names, this.rt.options.drainTimeoutMs);
    if (!idle) this.rt.options.logger.warn(`Gave up waiting for running handlers after ${this.rt.options.drainTimeoutMs}ms; unloading anyway.`);
  }

  private payloadHash(): string {
    return commandPayloadHash([
      ...this.registry.allCommands().map((e) => buildCommand(e.command).toJSON()),
      ...this.registry.allContextMenus().map((e) => buildContextMenu(e.contextMenu).toJSON()),
    ]);
  }

  /** onLoad for the given plugins, dependencies first; records each one's status. */
  private async loadStage(plugins: readonly Plugin[]): Promise<void> {
    for (const p of plugins) this.status.set(p.name, "registered");
    try {
      await runStage(plugins, "onLoad", async (p) => {
        const ctx = lifecycleContext(this.rt, p);
        await p.definition.onLoad?.(ctx);
        if (p.definition.provides) {
          const provided = await p.definition.provides(ctx);
          if (provided !== undefined) this.services.set(p.name, provided);
          else this.services.delete(p.name);
        }
        this.status.set(p.name, "loaded");
      }, { skipDependents: true, alreadyFailed: this.failedNames() });
    } finally {
      for (const p of plugins) {
        if (this.statusOf(p.name) === "loaded") this.attachOne(p);
        else {
          this.status.set(p.name, "failed");
          this.services.delete(p.name);
          this.eventBus.removePlugin(p.name);
          this.detachOne(p.name);
          await this.scopes.dispose(p);
        }
      }
    }
  }

  private async readyStage(plugins: readonly Plugin[]): Promise<void> {
    const client = this.readyClient;
    if (!client) return;
    const live = plugins.filter((p) => this.statusOf(p.name) === "loaded" || this.statusOf(p.name) === "registered");
    await runStage(live, "onReady", (p) => p.definition.onReady?.(eventContext(this.rt, p, client)), { skipDependents: true, alreadyFailed: this.failedNames() });
  }

  /** onUnload for plugins that are up, dependents first; scoped resources are released even when onUnload throws. */
  private async unloadStage(plugins: readonly Plugin[]): Promise<void> {
    const live = plugins.filter((p) => this.statusOf(p.name) === "loaded" || this.statusOf(p.name) === "registered").reverse();
    const rest = plugins.filter((p) => !live.includes(p));
    for (const p of rest) await this.scopes.dispose(p);
    await runStage(live, "onUnload", async (p) => {
      try {
        await p.definition.onUnload?.(lifecycleContext(this.rt, p));
      } finally {
        this.status.set(p.name, "unloaded");
        this.services.delete(p.name);
        this.eventBus.removePlugin(p.name);
        await this.scopes.dispose(p);
      }
    }, { skipDependents: false });
  }

  /** Listeners off, running handlers drained, then onUnload. Returns the failures instead of throwing. */
  private async takeDown(plugins: readonly Plugin[]): Promise<Failure[]> {
    for (const p of plugins) this.detachOne(p.name);
    await this.drain(plugins.map((p) => p.name));
    try {
      await this.unloadStage(plugins);
      return [];
    } catch (error) {
      return error instanceof LifecycleError ? [...error.failures] : [{ plugin: plugins[0]?.name ?? "?", error }];
    }
  }

  /** onLoad (when the framework loaded already), onReady (when it is ready), listeners on. */
  private async bringUp(plugins: readonly Plugin[]): Promise<void> {
    for (const p of plugins) this.status.set(p.name, "registered");
    if (!this.loadCalled) {
      for (const p of plugins) this.attachOne(p);
      return;
    }
    await this.loadStage(plugins);
    await this.readyStage(plugins.filter((p) => this.statusOf(p.name) === "loaded"));
  }

  private failedNames(): ReadonlySet<string> {
    return new Set([...this.status].filter(([, s]) => s === "failed").map(([n]) => n));
  }

  private fail(stage: string, failures: readonly Failure[]): never {
    const error = new LifecycleError(stage, failures);
    recordLifecycleFailure(this.lifecycleFailures, stage, error);
    throw error;
  }

  async tracked(stage: string, fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (error) {
      recordLifecycleFailure(this.lifecycleFailures, stage, error);
      throw error;
    }
  }
}
