/**
 * Just enough semver for plugin dependency ranges, so the package keeps zero
 * runtime dependencies. Versions are MAJOR.MINOR.PATCH with an optional
 * -prerelease (build metadata after "+" is ignored). Ranges support what
 * package.json authors write most: exact ("1.2.3", "=1.2.3"), caret ("^1.2"),
 * tilde ("~1.2.3"), comparisons (">=1.2.0 <2"), x-ranges ("1.x", "1.2.*",
 * "*"), hyphen ranges ("1.0.0 - 1.4.0") and "||" alternatives.
 *
 * A prerelease version only satisfies a range when one of the range's
 * comparators names the same MAJOR.MINOR.PATCH with a prerelease, as in npm.
 */

export interface SemVer {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease: readonly (string | number)[];
}

const VERSION = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

/** The parsed version, or null when `text` isn't a full MAJOR.MINOR.PATCH version. */
export function parseVersion(text: string): SemVer | null {
  if (typeof text !== "string") return null;
  const m = VERSION.exec(text.trim());
  if (!m) return null;
  const prerelease = m[4] ? m[4].split(".").map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : [];
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), prerelease };
}

/** Negative when a < b, 0 when equal, positive when a > b (semver precedence). */
export function compareVersions(a: SemVer, b: SemVer): number {
  const core = a.major - b.major || a.minor - b.minor || a.patch - b.patch;
  if (core) return core;
  if (!a.prerelease.length || !b.prerelease.length) return b.prerelease.length - a.prerelease.length;
  for (let i = 0; i < Math.max(a.prerelease.length, b.prerelease.length); i++) {
    const x = a.prerelease[i];
    const y = b.prerelease[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === "number" && typeof y === "number") return x - y;
    if (typeof x === "number") return -1;
    if (typeof y === "number") return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

type Op = "<" | "<=" | ">" | ">=" | "=";
interface Comparator { readonly op: Op; readonly version: SemVer }

/** A partial version as written in a range: "1", "1.2", "1.x", "*". Missing parts are null. */
interface Partial3 { major: number | null; minor: number | null; patch: number | null; prerelease: (string | number)[] }

const PARTIAL = /^v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

function parsePartial(text: string): Partial3 | null {
  const m = PARTIAL.exec(text);
  if (!m) return null;
  const part = (s: string | undefined): number | null => (s === undefined || /^[xX*]$/.test(s) ? null : Number(s));
  const p: Partial3 = { major: part(m[1]), minor: part(m[2]), patch: part(m[3]), prerelease: m[4] ? m[4].split(".").map((x) => (/^\d+$/.test(x) ? Number(x) : x)) : [] };
  // "1.x.3" is not meaningful: once a part is a wildcard, the rest must be too.
  if ((p.major === null && (p.minor !== null || p.patch !== null)) || (p.minor === null && p.patch !== null)) return null;
  if (p.prerelease.length && p.patch === null) return null;
  return p;
}

const v = (major: number, minor: number, patch: number, prerelease: readonly (string | number)[] = []): SemVer => ({ major, minor, patch, prerelease });

/** The comparators one range term stands for. */
function expand(op: string, p: Partial3): Comparator[] | null {
  const { major, minor, patch, prerelease } = p;
  // "*", ">=*", "^*": anything. "<*" and ">*": nothing.
  if (major === null) return op === "<" || op === ">" ? [{ op: "<", version: v(0, 0, 0, [0]) }] : [];
  const lo = v(major, minor ?? 0, patch ?? 0, prerelease);
  const upTo = minor === null ? v(major + 1, 0, 0, [0]) : patch === null ? v(major, minor + 1, 0, [0]) : null;
  switch (op) {
    case "":
    case "=":
      return upTo ? [{ op: ">=", version: lo }, { op: "<", version: upTo }] : [{ op: "=", version: lo }];
    case "^": {
      const hi = major > 0 || minor === null ? v(major + 1, 0, 0, [0]) : (minor ?? 0) > 0 || patch === null ? v(major, (minor ?? 0) + 1, 0, [0]) : v(major, minor ?? 0, (patch ?? 0) + 1, [0]);
      return [{ op: ">=", version: lo }, { op: "<", version: hi }];
    }
    case "~":
      return [{ op: ">=", version: lo }, { op: "<", version: minor === null ? v(major + 1, 0, 0, [0]) : v(major, minor + 1, 0, [0]) }];
    case ">":
      return upTo ? [{ op: ">=", version: upTo }] : [{ op: ">", version: lo }];
    case ">=":
      return [{ op: ">=", version: lo }];
    case "<":
      return [{ op: "<", version: v(lo.major, lo.minor, lo.patch, prerelease.length ? prerelease : [0]) }];
    case "<=":
      return upTo ? [{ op: "<", version: upTo }] : [{ op: "<=", version: lo }];
    default:
      return null;
  }
}

/** Parses a range into alternatives of comparator sets, or null when it isn't a range this module understands. */
function parseRange(range: string): Comparator[][] | null {
  if (typeof range !== "string" || range.length > 256) return null;
  const alternatives: Comparator[][] = [];
  for (const alt of range.split("||")) {
    const text = alt.trim().replace(/(<=|>=|[<>=^~])\s+/g, "$1");
    const set: Comparator[] = [];
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(text);
    if (hyphen) {
      const a = parsePartial(hyphen[1]!);
      const b = parsePartial(hyphen[2]!);
      const lo = a && expand(">=", a);
      const hi = b && expand("<=", b);
      if (!lo || !hi) return null;
      alternatives.push([...lo, ...hi]);
      continue;
    }
    for (const term of text ? text.split(/\s+/) : ["*"]) {
      const m = /^(<=|>=|<|>|=|\^|~)?(.*)$/.exec(term);
      const partial = m ? parsePartial(m[2]!) : null;
      const comparators = partial ? expand(m![1] ?? "", partial) : null;
      if (!comparators) return null;
      set.push(...comparators);
    }
    alternatives.push(set);
  }
  return alternatives;
}

function test(c: Comparator, version: SemVer): boolean {
  const d = compareVersions(version, c.version);
  switch (c.op) {
    case "<": return d < 0;
    case "<=": return d <= 0;
    case ">": return d > 0;
    case ">=": return d >= 0;
    case "=": return d === 0;
  }
}

/** True when `range` is a range this module can check. */
export function isValidRange(range: string): boolean {
  return parseRange(range) !== null;
}

/** Whether `version` satisfies `range`. An invalid version or range never does. */
export function satisfies(version: string, range: string): boolean {
  const parsed = parseVersion(version);
  const alternatives = parseRange(range);
  if (!parsed || !alternatives) return false;
  return alternatives.some((set) => {
    if (!set.every((c) => test(c, parsed))) return false;
    if (!parsed.prerelease.length) return true;
    // Prereleases only match a comparator on the same release that has a prerelease itself.
    return set.some((c) => c.version.prerelease.length > 0 && !(c.version.prerelease.length === 1 && c.version.prerelease[0] === 0) && c.version.major === parsed.major && c.version.minor === parsed.minor && c.version.patch === parsed.patch);
  });
}
