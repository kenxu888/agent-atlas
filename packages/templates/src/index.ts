export const TEMPLATES_VERSION = "0.1.0";

export * from "./catalog.js";
export * from "./render.js";
export {
  computeContentHash, extractSyncHeaderHash, parseSyncHeader, syncFromCanonical,
  type SyncedOutputFile, type SyncOptions, type SyncPlanResult,
} from "./sync.js";
