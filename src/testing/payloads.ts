/** Payload snapshots and reply inspection helpers for the test harness. */
import type { RecordedReply } from "./mocks";

/** A reply, an interaction result, or a list of replies. */
export interface ReplySource {
  readonly replies?: readonly RecordedReply[];
}

export interface CustomIdQuery {
  /** Match a component whose label is exactly this text. */
  readonly label?: string;
  /** Pick the nth matching component (0-based, default 0). */
  readonly index?: number;
}

interface ComponentInfo {
  readonly customId: string;
  readonly label: string | null;
}

function toPlain(node: unknown): unknown {
  if (typeof node === "object" && node !== null && typeof (node as { toJSON?: unknown }).toJSON === "function") {
    return (node as { toJSON(): unknown }).toJSON();
  }
  return node;
}

function collect(node: unknown, out: ComponentInfo[]): void {
  const plain = toPlain(node);
  if (typeof plain !== "object" || plain === null) return;
  const obj = plain as Record<string, unknown>;
  const id = obj["custom_id"] ?? obj["customId"];
  if (typeof id === "string" && id.length > 0) {
    const label = obj["label"];
    out.push({ customId: id, label: typeof label === "string" ? label : null });
  }
  const children = obj["components"];
  if (Array.isArray(children)) for (const child of children) collect(child, out);
}

/**
 * The customId of a button or select menu in a reply, e.g. after a command
 * answered with confirmButtons(). Searches the replies in order, then every
 * component in each reply. Throws a clear error when nothing matches.
 */
export function customIdInReply(source: ReplySource | RecordedReply, query: CustomIdQuery = {}): string {
  const replies: readonly RecordedReply[] = "replies" in source && Array.isArray(source.replies) ? source.replies : [source as RecordedReply];
  const found: ComponentInfo[] = [];
  for (const reply of replies) collect(reply.payload, found);
  const matches = query.label === undefined ? found : found.filter((c) => c.label === query.label);
  const index = query.index ?? 0;
  if (!Number.isInteger(index) || index < 0) throw new TypeError("index must be a whole number, 0 or more");
  const picked = matches[index];
  if (!picked) {
    const where = query.label === undefined ? "the reply" : `the reply with label "${query.label}"`;
    const seen = found.length ? ` Components found: ${found.map((c) => `${c.label ?? "?"}->${c.customId}`).join(", ")}.` : " The reply has no components.";
    throw new Error(`No matching component in ${where}.${seen}`);
  }
  return picked.customId;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => compareText(a, b));
    const out: Record<string, unknown> = {};
    for (const [k, v] of entries) out[k] = normalize(v);
    return out;
  }
  return typeof value === "bigint" ? value.toString() : value;
}

function payloadKey(payload: unknown): string {
  const p = payload as { name?: unknown; type?: unknown } | null;
  const name = typeof p?.name === "string" ? p.name : "";
  return JSON.stringify(p?.type ?? 1).padStart(4, "0") + name;
}

/**
 * A stable, JSON-safe copy of registration payloads: object keys sorted, and
 * the list sorted by command type and name. Two equal command sets always give
 * the same value, so tests can compare snapshots directly.
 */
export function snapshotPayloads(payloads: readonly unknown[]): unknown[] {
  const normalized = payloads.map((p) => normalize(p) as Record<string, unknown>);
  normalized.sort((a, b) => compareText(payloadKey(a), payloadKey(b)));
  return normalized;
}

export interface PayloadSnapshots {
  readonly commands: readonly unknown[];
  readonly contextMenus: readonly unknown[];
}
