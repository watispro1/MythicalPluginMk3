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
}

/**
 * Run sequential schema migrations on a plugin's stored config object.
 * Each step key `n` upgrades version `n - 1` -> `n`.
 */
export function migrateConfig(options: MigrateConfigOptions): MigratedConfigResult {
  const key = options.versionKey ?? "_schemaVersion";
  const rawVersion = options.values[key];
  const fromVersion = typeof rawVersion === "number" && Number.isInteger(rawVersion) && rawVersion >= 0 ? rawVersion : 0;
  let current: Record<string, unknown> = { ...options.values };
  let version = fromVersion;
  while (version < options.currentVersion) {
    const next = version + 1;
    const step = options.migrations[next];
    if (step) current = { ...step(current) };
    version = next;
  }
  current[key] = options.currentVersion;
  return {
    values: current,
    fromVersion,
    toVersion: options.currentVersion,
    migrated: fromVersion < options.currentVersion,
  };
}
