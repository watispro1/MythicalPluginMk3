// ES module entry: re-exports the CommonJS build so both share one instance.
import cjs from "./observability.js";

export const {
  createObservabilityHandler,
  createObservabilityServer,
  healthToPrometheus,
  metricsToPrometheus,
} = cjs;
