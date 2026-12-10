"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.migrateConfig = migrateConfig;
/**
 * Run sequential schema migrations on a plugin's stored config object.
 * Each step key `n` upgrades version `n - 1` -> `n`.
 */
function migrateConfig(options) {
    const key = options.versionKey ?? "_schemaVersion";
    const target = options.currentVersion;
    if (!Number.isInteger(target) || target < 0)
        throw new TypeError(`migrateConfig: currentVersion must be a whole number, 0 or more (got ${String(target)})`);
    const rawVersion = options.values[key];
    const fromVersion = typeof rawVersion === "number" && Number.isInteger(rawVersion) && rawVersion >= 0 ? rawVersion : 0;
    if (fromVersion > target) {
        return { values: { ...options.values }, fromVersion, toVersion: fromVersion, migrated: false, fromNewerVersion: true };
    }
    let current = { ...options.values };
    let version = fromVersion;
    while (version < target) {
        const next = version + 1;
        const step = options.migrations[next];
        if (step) {
            const result = step(current);
            if (typeof result !== "object" || result === null || Array.isArray(result)) {
                throw new TypeError(`migrateConfig: migration ${next} must return an object`);
            }
            current = { ...result };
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
