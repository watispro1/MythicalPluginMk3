/**
 * What each plugin holds at runtime besides its definition: its client
 * listeners (from `events` and from ctx.on), its timers and cleanups, the
 * handlers still running, and its error count. Everything a plugin registers
 * through its context is released when the plugin unloads, so a reload or an
 * unload never leaves a listener or a timer behind.
 */
import type { Client, ClientEvents } from "discord.js";
import type { EventContext, Plugin } from "../types";

type Handler = (...args: unknown[]) => unknown;

/** One listener on a client: a plugin's (static or scoped) handler, or the interaction router (plugin null). */
interface Bound {
  readonly plugin: string | null;
  readonly event: keyof ClientEvents;
  readonly fn: (...args: unknown[]) => void;
  readonly client: Client;
  /** The scoped listener it came from, when it came from ctx.on. */
  readonly source: ScopedListener | null;
}

interface ScopedListener {
  readonly event: keyof ClientEvents;
  readonly handler: Handler;
}

export interface PluginErrorRecord {
  readonly where: string;
  readonly message: string;
  readonly at: string;
}

/** The state of one plugin's resources. */
export class PluginScope {
  readonly listeners = new Set<ScopedListener>();
  readonly cleanups: Array<() => unknown> = [];
  readonly timers = new Set<ReturnType<typeof setTimeout>>();
  readonly inFlight = new Set<Promise<unknown>>();
  errors = 0;
  lastError: PluginErrorRecord | null = null;
}

export interface ScopeHost {
  /** Log and report a failure of one of the plugin's handlers. */
  report(plugin: Plugin, error: unknown, where: string): void;
}

export class Scopes {
  private readonly scopes = new Map<string, PluginScope>();
  private bound: Bound[] = [];
  /** Plugins whose listeners are on a client, and which client. */
  private readonly clients = new Map<string, Client>();

  constructor(private readonly host: ScopeHost) {}

  get(name: string): PluginScope {
    let scope = this.scopes.get(name);
    if (!scope) this.scopes.set(name, (scope = new PluginScope()));
    return scope;
  }

  /** Runs a handler of the plugin, tracked until it settles; failures go to report(). */
  run(plugin: Plugin, where: string, fn: () => unknown): Promise<void> {
    const scope = this.get(plugin.name);
    const done: Promise<void> = Promise.resolve()
      .then(fn)
      .then(
        () => undefined,
        (error: unknown) => this.host.report(plugin, error, where),
      )
      .finally(() => scope.inFlight.delete(done));
    scope.inFlight.add(done);
    return done;
  }

  /** Tracks an externally awaited promise (commands, context menus, components, autocomplete) in a plugin's inFlight set. */
  track<T>(pluginName: string, promise: Promise<T>): Promise<T> {
    const scope = this.get(pluginName);
    const settled = promise.then(
      () => undefined,
      () => undefined,
    );
    const done = settled.finally(() => scope.inFlight.delete(done));
    scope.inFlight.add(done);
    return promise;
  }

  /** Waits until the plugins (all when omitted) have no handler running, or `timeoutMs` passed. True when idle. */
  async idle(names?: readonly string[], timeoutMs = Infinity): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const pending = [...this.scopes.entries()].filter(([n]) => !names || names.includes(n)).flatMap(([, s]) => [...s.inFlight]);
      if (!pending.length) return true;
      const left = deadline - Date.now();
      if (left <= 0) return false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const wait = Number.isFinite(left) ? new Promise<void>((r) => (timer = setTimeout(r, left))) : null;
      await Promise.race(wait ? [Promise.allSettled(pending), wait] : [Promise.allSettled(pending)]);
      if (timer) clearTimeout(timer);
    }
  }

  /** Binds the router (plugin null) or any other listener that isn't a plugin handler. */
  bindRaw(client: Client, event: keyof ClientEvents, fn: (...args: unknown[]) => void): void {
    client.on(event, fn);
    this.bound.push({ plugin: null, event, fn, client, source: null });
  }

  /** Puts a plugin's `events` handlers and its ctx.on listeners on the client. */
  attach(plugin: Plugin, client: Client, ctx: () => EventContext): void {
    if (this.clients.has(plugin.name)) return;
    this.clients.set(plugin.name, client);
    for (const [event, handler] of Object.entries(plugin.definition.events ?? {})) {
      if (typeof handler !== "function") continue;
      const context = ctx();
      const fn = (...args: unknown[]): void => {
        void this.run(plugin, `event ${event}`, () => (handler as (c: EventContext, ...a: unknown[]) => unknown)(context, ...args));
      };
      client.on(event, fn);
      this.bound.push({ plugin: plugin.name, event: event as keyof ClientEvents, fn, client, source: null });
    }
    for (const listener of this.get(plugin.name).listeners) this.bindScoped(plugin, client, listener);
  }

  /** Takes listeners off the client they were added to (not whatever client is current). */
  detach(which: (plugin: string | null) => boolean): void {
    this.bound = this.bound.filter((b) => {
      if (!which(b.plugin)) return true;
      b.client.off(b.event, b.fn);
      return false;
    });
    for (const name of [...this.clients.keys()]) if (which(name)) this.clients.delete(name);
  }

  /** Whether the plugin's listeners are on a client now. */
  isAttached(name: string): boolean {
    return this.clients.has(name);
  }

  listenerCount(name: string): number {
    return this.bound.filter((b) => b.plugin === name).length;
  }

  /** ctx.on(): remembered in the scope, and bound now when the plugin is active. */
  addListener(plugin: Plugin, event: keyof ClientEvents, handler: Handler): () => void {
    if (typeof handler !== "function") throw new TypeError("ctx.on needs a handler function");
    const listener: ScopedListener = { event, handler };
    const scope = this.get(plugin.name);
    scope.listeners.add(listener);
    const client = this.clients.get(plugin.name);
    if (client) this.bindScoped(plugin, client, listener);
    return () => {
      scope.listeners.delete(listener);
      this.bound = this.bound.filter((b) => {
        if (b.source !== listener) return true;
        b.client.off(b.event, b.fn);
        return false;
      });
    };
  }

  addCleanup(plugin: Plugin, fn: () => unknown): () => void {
    if (typeof fn !== "function") throw new TypeError("ctx.onCleanup needs a function");
    const scope = this.get(plugin.name);
    scope.cleanups.push(fn);
    return () => {
      const at = scope.cleanups.lastIndexOf(fn);
      if (at !== -1) scope.cleanups.splice(at, 1);
    };
  }

  addTimer(plugin: Plugin, fn: () => unknown, ms: number, repeat: boolean): () => void {
    if (typeof fn !== "function") throw new TypeError("ctx.setTimeout/ctx.setInterval need a function");
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) throw new TypeError("ctx.setTimeout/ctx.setInterval need a delay in milliseconds, 0 or more");
    const scope = this.get(plugin.name);
    const tick = (): void => {
      if (!repeat) scope.timers.delete(timer);
      void this.run(plugin, "timer", fn);
    };
    const timer = repeat ? setInterval(tick, Math.max(1, ms)) : setTimeout(tick, ms);
    timer.unref?.();
    scope.timers.add(timer);
    return () => {
      clearTimeout(timer);
      scope.timers.delete(timer);
    };
  }

  /**
   * Releases what the plugin registered through its context: timers cleared,
   * scoped listeners removed, cleanups run (last first). Cleanup errors are
   * reported, and every cleanup runs.
   */
  async dispose(plugin: Plugin): Promise<void> {
    const scope = this.get(plugin.name);
    for (const timer of scope.timers) clearTimeout(timer);
    scope.timers.clear();
    this.bound = this.bound.filter((b) => {
      if (b.plugin !== plugin.name || !b.source) return true;
      b.client.off(b.event, b.fn);
      return false;
    });
    scope.listeners.clear();
    const cleanups = scope.cleanups.splice(0).reverse();
    for (const fn of cleanups) {
      try {
        await fn();
      } catch (error) {
        this.host.report(plugin, error, "cleanup");
      }
    }
  }

  /** Forgets a plugin removed from the framework. */
  forget(name: string): void {
    this.detach((p) => p === name);
    this.scopes.delete(name);
  }

  private bindScoped(plugin: Plugin, client: Client, listener: ScopedListener): void {
    const fn = (...args: unknown[]): void => {
      void this.run(plugin, `listener ${String(listener.event)}`, () => listener.handler(...args));
    };
    client.on(listener.event, fn);
    this.bound.push({ plugin: plugin.name, event: listener.event, fn, client, source: listener });
  }
}
