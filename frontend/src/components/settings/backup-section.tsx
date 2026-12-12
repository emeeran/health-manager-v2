import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  HardDriveDownload,
  Info,
  Loader2,
  Undo2,
} from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import {
  backupDownloadUrl,
  cancelRestore,
  createBackup,
  getBackupCopyStatus,
  getBackupSchedule,
  getRestoreStatus,
  requestRestore,
  updateBackupSchedule,
  type BackupCopyStatus,
  type BackupSchedule,
  type RestoreStatus,
} from "../../lib/api/backup";
import { formatFileSize } from "../../lib/types/attachment";
import type { BackupInfo } from "../../lib/types/backup";
import { INPUT_CLASS, errorMessage, formatDateTime } from "../../lib/utils";
import { useConfirm } from "../shared/confirm-dialog";

export function BackupSection() {
  const confirm = useConfirm();
  const {
    data: backups,
    isLoading,
    mutate,
  } = useSWR<BackupInfo[]>("/backup/list");
  const { data: schedule, mutate: mutateSchedule } = useSWR<BackupSchedule>(
    "backup-schedule",
    () => getBackupSchedule().then((res) => res.schedule),
  );
  const { data: copyStatus, mutate: mutateCopyStatus } =
    useSWR<BackupCopyStatus>("/backup/copy-status", getBackupCopyStatus);
  const { data: restoreStatus, mutate: mutateRestoreStatus } =
    useSWR<RestoreStatus>("/backup/restore-status", getRestoreStatus);
  const [creating, setCreating] = useState(false);
  const [restoringName, setRestoringName] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleScheduleChange(value: BackupSchedule) {
    // Optimistic: the selector should feel instant; revert on failure.
    const previous = schedule;
    setError(null);
    mutateSchedule(value, { revalidate: false });
    try {
      await updateBackupSchedule(value);
      if (value === "off") {
        setNotice("Automatic backups are off — remember to back up manually.");
      } else {
        setNotice(
          `Automatic backups run ${value === "daily" ? "every day" : "every week"}.`,
        );
      }
    } catch (err) {
      setError(errorMessage(err, "Could not change the schedule."));
      if (previous) mutateSchedule(previous, { revalidate: false });
    }
  }

  async function handleCreate() {
    setCreating(true);
    setError(null);
    try {
      const { filename } = await createBackup();
      await Promise.all([mutate(), mutateCopyStatus()]);
      setNotice(`Backup created: ${filename}`);
    } catch (err) {
      setError(errorMessage(err, "Backup failed."));
    } finally {
      setCreating(false);
    }
  }

  async function handleRestore(backup: BackupInfo) {
    const ok = await confirm({
      title: `Restore "${backup.filename}"?`,
      message:
        "It is applied the next time the app starts: all current data will be replaced by this archive (a safety copy of the current database is kept). You'll need to sign in again afterwards.",
      confirmLabel: "Queue restore",
      tone: "danger",
    });
    if (!ok) return;
    setRestoringName(backup.filename);
    setError(null);
    try {
      const { message } = await requestRestore(backup.filename);
      setNotice(message);
      await mutateRestoreStatus();
    } catch (err) {
      setError(errorMessage(err, "Restore request failed."));
    } finally {
      setRestoringName(null);
    }
  }

  async function handleCancelRestore() {
    setError(null);
    try {
      await cancelRestore();
      setNotice("Restore cancelled.");
    } catch (err) {
      setError(errorMessage(err, "Could not cancel the restore."));
    } finally {
      await mutateRestoreStatus();
    }
  }

  return (
    <section
      aria-label="Backup & restore"
      className="space-y-3 rounded-xl border border-border bg-card p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Archive className="size-4 text-primary" aria-hidden />
          Backup & restore
        </h2>
        <button
          type="button"
          onClick={() => void handleCreate()}
          disabled={creating}
          className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {creating ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <HardDriveDownload className="size-4" aria-hidden />
          )}
          Create backup
        </button>
      </div>

      <CopyStatus status={copyStatus} />
      <RestoreStatusNote
        status={restoreStatus}
        onCancel={() => void handleCancelRestore()}
      />

      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">Automatic backup</span>
        <select
          value={schedule ?? "daily"}
          onChange={(e) =>
            void handleScheduleChange(e.target.value as BackupSchedule)
          }
          disabled={schedule === undefined}
          className={`${INPUT_CLASS} w-auto`}
        >
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="off">Off</option>
        </select>
        <span className="text-xs text-muted-foreground">
          Runs on the server; archives are pruned after 30 days.
        </span>
      </label>

      {notice && (
        <p
          role="status"
          className="rounded-lg bg-primary/10 px-3 py-2 text-sm text-primary"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {error}
        </p>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Loading backups…
        </div>
      ) : !backups || backups.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-background p-6 text-center text-sm text-muted-foreground">
          No backups yet. Create one before installing updates.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="py-2 pr-3">File</th>
                <th className="py-2 pr-3">Size</th>
                <th className="py-2 pr-3">Created</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {backups.map((backup) => (
                <tr
                  key={backup.filename}
                  className="border-b border-border/60 last:border-0"
                >
                  <td className="py-2.5 pr-3 font-mono text-xs">
                    {backup.filename}
                  </td>
                  <td className="py-2.5 pr-3 tabular-nums text-muted-foreground">
                    {formatFileSize(backup.size_bytes)}
                  </td>
                  <td className="py-2.5 pr-3 text-muted-foreground">
                    {new Date(backup.created_at).toLocaleString(undefined, {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </td>
                  <td className="py-2.5">
                    <div className="flex items-center justify-end gap-2">
                      <a
                        href={backupDownloadUrl(backup.filename)}
                        download
                        className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs transition-colors hover:bg-muted"
                      >
                        <Download className="size-3.5" aria-hidden />
                        Download
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleRestore(backup)}
                        disabled={restoringName === backup.filename}
                        className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs text-danger transition-colors hover:bg-danger/10 disabled:opacity-50"
                      >
                        {restoringName === backup.filename ? (
                          <Loader2
                            className="size-3.5 animate-spin"
                            aria-hidden
                          />
                        ) : (
                          <Undo2 className="size-3.5" aria-hidden />
                        )}
                        Restore
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Where archives are copied off this machine, and whether that works. */
function RestoreStatusNote({
  status,
  onCancel,
}: {
  status?: RestoreStatus;
  onCancel: () => void;
}) {
  if (!status) return null;
  if (status.pending) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-warning/10 px-3 py-2 text-sm">
        <Undo2 className="size-4 shrink-0" aria-hidden />
        <span className="flex-1">
          Restore of <code>{status.pending}</code> is queued — restart the app
          to apply it.
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md border border-border px-2 py-1 text-xs font-medium hover:bg-muted"
        >
          Cancel restore
        </button>
      </div>
    );
  }
  const last = status.last_result;
  if (!last) return null;
  if (last.status === "failed") {
    return (
      <p className="flex items-start gap-2 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          The last restore ({last.filename ?? "unknown archive"},{" "}
          {formatDateTime(last.at)}) failed: {last.error}
        </span>
      </p>
    );
  }
  return (
    <p className="flex items-center gap-2 text-xs text-muted-foreground">
      <CheckCircle2 className="size-3.5 text-primary" aria-hidden />
      Last restored from <code>{last.filename}</code> on{" "}
      {formatDateTime(last.at)}.
    </p>
  );
}

function CopyStatus({ status }: { status?: BackupCopyStatus }) {
  if (!status) return null;
  if (!status.copy_dir) {
    return (
      <p className="flex items-start gap-2 rounded-lg bg-warning/10 px-3 py-2 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        <span>
          Backups only exist on this machine. Set <code>BACKUP_COPY_DIR</code>{" "}
          in the server&apos;s <code>.env</code> to a USB drive, NAS or synced
          folder to copy every new backup there automatically — or download them
          below.
        </span>
      </p>
    );
  }
  const failed =
    !!status.last_copy_error &&
    (!status.last_copy_at ||
      (status.last_copy_error_at ?? "") > status.last_copy_at);
  if (failed) {
    return (
      <p
        role="alert"
        className="flex items-start gap-2 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger"
      >
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          The last copy to <code>{status.copy_dir}</code> failed
          {status.last_copy_error_at &&
            ` (${formatDateTime(status.last_copy_error_at)})`}
          : {status.last_copy_error}. The local backup is fine — check the drive
          or folder is connected.
        </span>
      </p>
    );
  }
  return (
    <p className="flex items-start gap-2 rounded-lg bg-primary/5 px-3 py-2 text-sm text-muted-foreground">
      <CheckCircle2
        className="mt-0.5 size-4 shrink-0 text-primary"
        aria-hidden
      />
      <span>
        New backups are copied to <code>{status.copy_dir}</code>
        {status.last_copy_at
          ? ` — last copy ${formatDateTime(status.last_copy_at)}.`
          : " — no copy made yet."}
      </span>
    </p>
  );
}
