// ES module entry: re-exports the CommonJS build so both share one instance.
import cjs from "./mongo.js";

export const {
  MongoConfigStore,
} = cjs;
