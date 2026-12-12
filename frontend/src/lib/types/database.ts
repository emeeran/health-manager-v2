/** Shape of GET /api/v1/database/integrity (backend check_integrity). */

export interface OrphanCount {
  table: string;
  column: string;
  references: string;
  count: number;
}

export interface AttachmentCheck {
  checked: number;
  missing: number;
  missing_paths: string[];
  sample_limit: number;
}

export interface DatabaseIntegrity {
  ok: boolean;
  engine: string;
  integrity_check: string[];
  orphans: OrphanCount[];
  orphan_count: number;
  attachment_check: AttachmentCheck;
  duration_ms: number;
  notes: string[];
}

/** Shape of POST /api/v1/database/repair-orphans. */
export interface OrphanRepairResult {
  deleted: Record<string, number>;
  nulled: Record<string, number>;
  files_removed: number;
  total: number;
}
