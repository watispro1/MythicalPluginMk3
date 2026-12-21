// ES module entry: re-exports the CommonJS build so both share one instance.
import cjs from "./postgres.js";

export const {
  PostgresConfigStore,
  ensurePostgresSchema,
} = cjs;
