import { apiRequest } from "../api-client";

export type BackupSchedule = "off" | "daily" | "weekly";

/** Automatic local backup cadence (default daily — see Settings → Backup). */
export function getBackupSchedule(): Promise<{ schedule: BackupSchedule }> {
  return apiRequest<{ schedule: BackupSchedule }>("/backup/schedule");
}

export function updateBackupSchedule(
  schedule: BackupSchedule,
): Promise<{ schedule: BackupSchedule }> {
  return apiRequest<{ schedule: BackupSchedule }>("/backup/schedule", {
    method: "PUT",
    body: { schedule },
  });
}

export function createBackup(): Promise<{
  filename: string;
  copied: boolean;
}> {
  return apiRequest<{ filename: string; copied: boolean }>("/backup/create", {
    method: "POST",
  });
}

/** Off-machine copy target (BACKUP_COPY_DIR) and the last copy's outcome. */
export interface BackupCopyStatus {
  copy_dir: string | null;
  last_copy_at: string | null;
  last_copy_archive: string | null;
  last_copy_error: string | null;
  last_copy_error_at: string | null;
}

export function getBackupCopyStatus(): Promise<BackupCopyStatus> {
  return apiRequest<BackupCopyStatus>("/backup/copy-status");
}

/** Direct download URL (Content-Disposition: attachment, cookies sent). */
export function backupDownloadUrl(filename: string): string {
  return `/api/v1/backup/download/${encodeURIComponent(filename)}`;
}

/**
 * Queue a privileged restore. The backend restarts while applying it, so the
 * caller should warn before confirming.
 */
export function requestRestore(filename: string): Promise<{ message: string }> {
  return apiRequest<{ message: string }>("/backup/restore-request", {
    method: "POST",
    body: { filename },
  });
}
