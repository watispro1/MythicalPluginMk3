/**
 * Typed handles for inter-plugin services. A plugin exports a ServiceKey<T>
 * alongside its definition, provides the implementation in `provides(ctx)`,
 * and dependents call `ctx.service(key)` or `ctx.requireService(key)` without
 * manual casts.
 */
import { FRAMEWORK_NAME } from "./meta";

const SERVICE_KEY = Symbol.for(`${FRAMEWORK_NAME}/service-key`);

export interface ServiceKey<T> {
  readonly [SERVICE_KEY]: true;
  readonly plugin: string;
  /** Type brand only; never set at runtime. */
  readonly __type?: T;
}

export function defineServiceKey<T>(plugin: string): ServiceKey<T> {
  if (typeof plugin !== "string" || !plugin) throw new TypeError("defineServiceKey needs a plugin name");
  return Object.freeze({ [SERVICE_KEY]: true as const, plugin });
}

export function isServiceKey(value: unknown): value is ServiceKey<unknown> {
  return typeof value === "object" && value !== null && (value as Partial<ServiceKey<unknown>>)[SERVICE_KEY] === true;
}

export function servicePluginName(key: ServiceKey<unknown> | string): string {
  if (typeof key === "string") return key;
  if (isServiceKey(key)) return key.plugin;
  throw new TypeError("service key must be a plugin name or a key from defineServiceKey()");
}
