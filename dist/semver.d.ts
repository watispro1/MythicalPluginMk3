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
/** The parsed version, or null when `text` isn't a full MAJOR.MINOR.PATCH version. */
export declare function parseVersion(text: string): SemVer | null;
/** Negative when a < b, 0 when equal, positive when a > b (semver precedence). */
export declare function compareVersions(a: SemVer, b: SemVer): number;
/** True when `range` is a range this module can check. */
export declare function isValidRange(range: string): boolean;
/** Whether `version` satisfies `range`. An invalid version or range never does. */
export declare function satisfies(version: string, range: string): boolean;
