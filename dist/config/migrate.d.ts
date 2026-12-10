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
export declare function migrateConfig(options: MigrateConfigOptions): MigratedConfigResult;
