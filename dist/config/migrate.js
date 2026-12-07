"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.migrateConfig = migrateConfig;
/**
 * Run sequential schema migrations on a plugin's stored config object.
 * Each step key `n` upgrades version `n - 1` -> `n`.
 */
function migrateConfig(options) {
    const key = options.versionKey ?? "_schemaVersion";
    const rawVersion = options.values[key];
    const fromVersion = typeof rawVersion === "number" && Number.isInteger(rawVersion) && rawVersion >= 0 ? rawVersion : 0;
    let current = { ...options.values };
    let version = fromVersion;
    while (version < options.currentVersion) {
        const next = version + 1;
        const step = options.migrations[next];
        if (step)
            current = { ...step(current) };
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
