import { apiRequest } from "../api-client";
import type { DatabaseIntegrity, OrphanRepairResult } from "../types/database";

/** Read-only structural integrity scan — safe for any authenticated user. */
export function getDatabaseIntegrity(): Promise<DatabaseIntegrity> {
  return apiRequest<DatabaseIntegrity>("/database/integrity");
}

/** Delete orphaned rows and null dangling references — instance admin only. */
export function repairOrphans(): Promise<OrphanRepairResult> {
  return apiRequest<OrphanRepairResult>("/database/repair-orphans", {
    method: "POST",
  });
}
