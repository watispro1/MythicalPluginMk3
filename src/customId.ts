/**
 * Versioned customIds: `prefix:plugin:handler:v2:arg1:arg2`.
 *
 * Buttons stay on messages for months, so a handler that changes the meaning
 * of its arguments bumps its version and lists the versions it still accepts.
 * The router can then tell an old button from a broken one.
 */
import { FrameworkError } from "./errors";

/** Discord's limit for a component customId. */
export const CUSTOM_ID_MAX = 100;

const SEP = ":";
const NAME = /^[a-z0-9-]{1,32}$/;
const PREFIX = /^[a-z0-9-]{1,16}$/;

export interface ParsedCustomId {
  readonly plugin: string;
  readonly handler: string;
  readonly version: number;
  readonly args: readonly string[];
}

function escapeArg(arg: string): string {
  return arg.replace(/%/g, "%25").replace(/:/g, "%3A");
}

function unescapeArg(arg: string): string {
  return arg.replace(/%3A/gi, ":").replace(/%25/g, "%");
}

export function isValidPrefix(prefix: string): boolean {
  return PREFIX.test(prefix);
}

export function encodeCustomId(prefix: string, plugin: string, handler: string, version: number, args: readonly string[] = []): string {
  if (!PREFIX.test(prefix) || !NAME.test(plugin) || !NAME.test(handler)) {
    throw new FrameworkError("invalid_custom_id", `Bad customId part in ${prefix}/${plugin}/${handler}`);
  }
  if (!Number.isInteger(version) || version < 1) throw new FrameworkError("invalid_custom_id", `Bad customId version ${version} for ${plugin}/${handler}`);
  const id = [prefix, plugin, handler, `v${version}`, ...args.map(escapeArg)].join(SEP);
  if (id.length > CUSTOM_ID_MAX) {
    throw new FrameworkError("custom_id_too_long", `customId for ${plugin}/${handler} is ${id.length} characters; Discord allows ${CUSTOM_ID_MAX}`);
  }
  return id;
}

/** The parts of a framework customId, or null when it isn't one (wrong prefix or malformed). */
export function parseCustomId(prefix: string, customId: string): ParsedCustomId | null {
  if (!customId.startsWith(`${prefix}${SEP}`)) return null;
  const [, plugin, handler, versionPart, ...rest] = customId.split(SEP);
  if (!plugin || !handler || !versionPart || !NAME.test(plugin) || !NAME.test(handler)) return null;
  const match = /^v(\d{1,4})$/.exec(versionPart);
  if (!match?.[1]) return null;
  const version = Number(match[1]);
  if (version < 1) return null;
  return { plugin, handler, version, args: rest.map(unescapeArg) };
}
