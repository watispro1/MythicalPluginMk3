/**
 * Typed pub/sub event bus for decoupled plugin-to-plugin communication.
 * Plugins define keys with `defineEventKey<Payload>("economy:balance-changed")`,
 * emit with `ctx.emitEvent(key, payload)`, and subscribe with
 * `ctx.onEvent(key, handler)`. Subscriptions registered through a plugin's
 * lifecycle context are removed automatically when the plugin unloads or is
 * disabled, and handler errors are isolated.
 */
import { FRAMEWORK_NAME } from "./meta";

const EVENT_KEY = Symbol.for(`${FRAMEWORK_NAME}/event-key`);

export interface EventKey<T = void> {
  readonly [EVENT_KEY]: true;
  readonly name: string;
  /** Type brand only; never set at runtime. */
  readonly __type?: T;
}

export function defineEventKey<T = void>(name: string): EventKey<T> {
  if (typeof name !== "string" || !name.trim()) throw new TypeError("defineEventKey needs a non-empty event name");
  return Object.freeze({ [EVENT_KEY]: true as const, name });
}

export function isEventKey(value: unknown): value is EventKey<unknown> {
  return typeof value === "object" && value !== null && (value as Partial<EventKey<unknown>>)[EVENT_KEY] === true;
}

export function eventKeyName(key: EventKey<unknown> | string): string {
  if (typeof key === "string" && key.trim()) return key;
  if (isEventKey(key)) return key.name;
  throw new TypeError("event key must be a non-empty string or a key from defineEventKey()");
}

export type PluginEventHandler<T = unknown> = (payload: T) => Promise<void> | void;

interface Subscription {
  readonly plugin: string | null;
  readonly event: string;
  readonly handler: PluginEventHandler<unknown>;
  readonly onError?: (error: unknown) => void;
}

export class PluginEventBus {
  private readonly subs = new Map<string, Set<Subscription>>();

  on(
    event: string,
    handler: PluginEventHandler<unknown>,
    options: { readonly plugin?: string | null; readonly onError?: (error: unknown) => void } = {},
  ): () => void {
    const sub: Subscription = { plugin: options.plugin ?? null, event, handler, onError: options.onError };
    let bucket = this.subs.get(event);
    if (!bucket) this.subs.set(event, (bucket = new Set()));
    bucket.add(sub);
    return () => {
      bucket.delete(sub);
      if (bucket.size === 0) this.subs.delete(event);
    };
  }

  async emit(event: string, payload: unknown, isActive: (plugin: string) => boolean): Promise<number> {
    const bucket = this.subs.get(event);
    if (!bucket || bucket.size === 0) return 0;
    const list = [...bucket];
    let delivered = 0;
    for (const sub of list) {
      if (sub.plugin !== null && !isActive(sub.plugin)) continue;
      delivered += 1;
      try {
        await sub.handler(payload);
      } catch (error) {
        sub.onError?.(error);
      }
    }
    return delivered;
  }

  removePlugin(plugin: string): void {
    for (const [event, bucket] of this.subs) {
      for (const sub of bucket) {
        if (sub.plugin === plugin) bucket.delete(sub);
      }
      if (bucket.size === 0) this.subs.delete(event);
    }
  }
}
