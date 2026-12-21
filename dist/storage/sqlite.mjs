// ES module entry: re-exports the CommonJS build so both share one instance.
import cjs from "./sqlite.js";

export const {
  SqliteConfigStore,
} = cjs;
