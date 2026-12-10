export type ConfigMigration = (values: Record<string, unknown>) => Record<string, unknown>;

export interface MigrateConfigOptions {
  readonly currentVersion: number;
  readonly versionKey?: string;
  readonly migrations: Readonly<Record<number, ConfigMigration>>;
  readonly values: Readonly<Record<string, unknown>>;
}

export interface MigratedConfigResult {
  readonly values: Record<string, unknown>;
  readonly fromVersion: number;
  readonly toVersion: number;
  readonly migrated: boolean;
  /**
   * True when the stored version is newer than `currentVersion` (written by a
   * newer build of the bot). The values are returned untouched so a rollback
   * never stamps newer data with an older version.
   */
  readonly fromNewerVersion: boolean;
}

/**
 * Run sequential schema migrations on a plugin's stored config object.
 * Each step key `n` upgrades version `n - 1` -> `n`.
 */
export function migrateConfig(options: MigrateConfigOptions): MigratedConfigResult {
  const key = options.versionKey ?? "_schemaVersion";
  const target = options.currentVersion;
  if (!Number.isInteger(target) || target < 0) throw new TypeError(`migrateConfig: currentVersion must be a whole number, 0 or more (got ${String(target)})`);
  const rawVersion = options.values[key];
  const fromVersion = typeof rawVersion === "number" && Number.isInteger(rawVersion) && rawVersion >= 0 ? rawVersion : 0;
  if (fromVersion > target) {
    return { values: { ...options.values }, fromVersion, toVersion: fromVersion, migrated: false, fromNewerVersion: true };
  }
  let current: Record<string, unknown> = { ...options.values };
  let version = fromVersion;
  while (version < target) {
    const next = version + 1;
    const step = options.migrations[next];
    if (step) {
      const result: unknown = step(current);
      if (typeof result !== "object" || result === null || Array.isArray(result)) {
        throw new TypeError(`migrateConfig: migration ${next} must return an object`);
      }
      current = { ...(result as Record<string, unknown>) };
    }
    version = next;
  }
  current[key] = target;
  return {
    values: current,
    fromVersion,
    toVersion: target,
    migrated: fromVersion < target,
    fromNewerVersion: false,
  };
}
