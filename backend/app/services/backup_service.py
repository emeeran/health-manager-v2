"""Backup: encrypted archive of health.db + attachments, restore handoff.

The archive is a gzipped tar of the SQLite file (online backup via the
sqlite3 backup API on a temp copy) plus the attachments tree, encrypted
with the same Fernet key as everything else.

Restore cannot safely swap the DB under a running app, so it is two-step:
the API writes a request file (`.restore-request`), and the next app start
applies it in-process (`apply_pending_restore`, called from the lifespan
before migrations) — validating everything before live data is touched,
keeping the pre-restore DB as a safety copy, and recording the outcome in
`.restore-result` for the UI.
"""

import io
import json
import logging
import os
import shutil
import re
import sqlite3
import tarfile
import tempfile
from datetime import datetime
from pathlib import Path

from cryptography.fernet import InvalidToken

from app.core.config import get_settings
from app.core.encryption import decrypt_bytes, encrypt_bytes
from app.core.storage import storage_root

BACKUPS_DIR = Path("data/backups")
RESTORE_REQUEST = Path("data/.restore-request")
RESTORE_RESULT = Path("data/.restore-result")
ARCHIVE_NAME_PATTERN = r"^backup_\d{8}_\d{6}\.tar\.gz\.enc$"


def _sqlite_path() -> str:
    return get_settings().DATABASE_URL.replace("sqlite+aiosqlite:///", "")


def _sqlite_snapshot() -> bytes:
    """Consistent copy of the live DB via the sqlite3 backup API."""
    sqlite_path = _sqlite_path()
    tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    tmp.close()
    src = sqlite3.connect(sqlite_path)
    dst = sqlite3.connect(tmp.name)
    with dst:
        src.backup(dst)
    src.close()
    dst.close()
    data = Path(tmp.name).read_bytes()
    Path(tmp.name).unlink()
    return data


def create_backup() -> Path:
    """Write backups/backup_YYYYMMDD_HHMMSS.tar.gz.enc; return its path."""
    BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        db_bytes = _sqlite_snapshot()
        info = tarfile.TarInfo(name="health.db")
        info.size = len(db_bytes)
        tar.addfile(info, io.BytesIO(db_bytes))

        attachments = storage_root()
        for path in sorted(attachments.rglob("*")):
            if path.is_file():
                arcname = f"attachments/{path.relative_to(attachments)}"
                raw = path.read_bytes()
                info = tarfile.TarInfo(name=arcname)
                info.size = len(raw)
                tar.addfile(info, io.BytesIO(raw))

    filename = f"backup_{datetime.now().strftime('%Y%m%d_%H%M%S')}.tar.gz.enc"
    dest = BACKUPS_DIR / filename
    dest.write_bytes(encrypt_bytes(buf.getvalue()))
    return dest


def list_backups() -> list[dict]:
    if not BACKUPS_DIR.exists():
        return []
    out = []
    for path in sorted(BACKUPS_DIR.glob("backup_*.tar.gz.enc"), reverse=True):
        out.append(
            {
                "filename": path.name,
                "size_bytes": path.stat().st_size,
                "created_at": datetime.fromtimestamp(path.stat().st_mtime).isoformat(),
            }
        )
    return out


def read_backup(filename: str) -> bytes:
    """Decrypt+validate a backup archive name; return the tar bytes."""
    return decrypt_bytes(read_backup_bytes(filename))


def validate_archive(tar_bytes: bytes) -> None:
    """Raise unless the tar contains an intact SQLite health.db."""
    with tarfile.open(fileobj=io.BytesIO(tar_bytes), mode="r:gz") as tar:
        names = tar.getnames()
        if "health.db" not in names:
            raise ValueError("Archive does not contain health.db")
        extracted = tar.extractfile("health.db")
        assert extracted is not None
        head = extracted.read(16)
        if not head.startswith(b"SQLite format 3\x00"):
            raise ValueError("health.db is not a SQLite database")


def request_restore(filename: str) -> None:
    """Queue *filename* for ``apply_pending_restore`` on the next start."""
    archive_path(filename)  # validates the name and that it exists
    RESTORE_REQUEST.parent.mkdir(parents=True, exist_ok=True)
    RESTORE_REQUEST.write_text(filename + "\n")


def decrypt_or_raise(data: bytes) -> bytes:
    try:
        return decrypt_bytes(data)
    except InvalidToken as exc:
        raise ValueError("Backup was encrypted with a different key") from exc


# ── Scheduler support (ops jobs) ────────────────────────────────────────

RETENTION_DAYS = 30
STATE_FILE = BACKUPS_DIR / ".backup_state.json"


def read_backup_state() -> dict[str, object]:
    """Load the persisted backup state (last_run/last_archive), or {}."""
    import json

    try:
        loaded = json.loads(STATE_FILE.read_text())
        return loaded if isinstance(loaded, dict) else {}
    except (OSError, ValueError):
        return {}


def write_backup_state(state: dict) -> None:
    """Persist the backup state; failures are logged, never raised."""
    import json

    try:
        BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
        STATE_FILE.write_text(json.dumps(state))
    except OSError:
        logging.getLogger(__name__).warning("Could not write backup state file")


def prune_old_archives(days: int = RETENTION_DAYS) -> int:
    """Delete backup archives older than *days* (mtime-based, 30-day retention).

    Idempotent: re-running over a pruned dir deletes nothing. Never touches
    the state file or restore-request marker.
    """
    import os
    import time

    if not BACKUPS_DIR.exists():
        return 0
    cutoff = time.time() - days * 86400
    deleted = 0
    for entry in os.scandir(BACKUPS_DIR):
        if entry.is_file() and entry.name.startswith("backup_") and entry.stat().st_mtime < cutoff:
            try:
                os.remove(entry.path)
                deleted += 1
            except OSError:
                logging.getLogger(__name__).warning("Could not delete old backup: %s", entry.path)
    return deleted


def copy_offsite(archive: Path) -> None:
    """Copy *archive* into BACKUP_COPY_DIR (if configured) and prune copies
    there past the retention window. Raises OSError on any failure; the
    copy is written under a temp name and renamed so a half-written file
    never looks like a valid backup."""
    import os
    import shutil
    import time

    settings = get_settings()
    if not settings.BACKUP_COPY_DIR:
        return
    target = Path(settings.BACKUP_COPY_DIR).expanduser()
    if not target.is_dir():
        raise OSError(f"Backup copy folder not found: {target}")
    partial = target / f".{archive.name}.partial"
    shutil.copyfile(archive, partial)
    os.replace(partial, target / archive.name)

    cutoff = time.time() - settings.BACKUP_RETENTION_DAYS * 86400
    for entry in os.scandir(target):
        if (
            entry.is_file()
            and re.fullmatch(ARCHIVE_NAME_PATTERN, entry.name)
            and entry.stat().st_mtime < cutoff
        ):
            os.remove(entry.path)


def extract_archive(tar_bytes: bytes, dest_dir: Path) -> list[Path]:
    """Extract a decrypted backup archive into *dest_dir* (created if needed).

    Members: ``health.db`` and ``attachments/...``. Used by the round-trip
    verification path; rejects absolute/traversing member names.
    """
    dest_dir.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    with tarfile.open(fileobj=io.BytesIO(tar_bytes), mode="r:gz") as tar:
        for member in tar.getmembers():
            name = Path(member.name)
            if name.is_absolute() or ".." in name.parts:
                raise ValueError(f"Unsafe archive member: {member.name}")
            if not member.isfile():
                continue
            extracted = tar.extractfile(member)
            assert extracted is not None
            out = dest_dir / member.name
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(extracted.read())
            written.append(out)
    logging.getLogger(__name__).debug("Extracted %d archive members", len(written))
    return written


def restore_health_db(tar_bytes: bytes, dest_db: Path) -> Path:
    """Write the archived ``health.db`` out to *dest_db*; return its path.

    Caller validation is expected first (see ``validate_archive``).
    """
    for path in extract_archive(tar_bytes, dest_db.parent):
        if path.name == "health.db":
            if path != dest_db:
                path.rename(dest_db)
            return dest_db
    raise ValueError("Archive does not contain health.db")


# ── In-process restore (applied at startup) ─────────────────────────────

logger = logging.getLogger(__name__)


def pending_restore() -> str | None:
    """Archive name queued for the next start, or None."""
    try:
        return RESTORE_REQUEST.read_text().strip() or None
    except OSError:
        return None


def cancel_restore() -> bool:
    """Drop a queued restore; True when one was pending."""
    try:
        RESTORE_REQUEST.unlink()
        return True
    except FileNotFoundError:
        return False


def last_restore_result() -> dict | None:
    try:
        loaded = json.loads(RESTORE_RESULT.read_text())
        return loaded if isinstance(loaded, dict) else None
    except (OSError, ValueError):
        return None


def _write_result(status: str, filename: str | None, **extra: object) -> dict:
    result = {
        "status": status,
        "filename": filename,
        "at": datetime.now().isoformat(timespec="seconds"),
        **extra,
    }
    try:
        RESTORE_RESULT.parent.mkdir(parents=True, exist_ok=True)
        RESTORE_RESULT.write_text(json.dumps(result))
    except OSError:
        logger.warning("Could not write restore result file")
    return result


def _integrity_ok(db_path: Path) -> bool:
    conn = sqlite3.connect(db_path)
    try:
        return bool(conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok")
    except sqlite3.DatabaseError:
        return False
    finally:
        conn.close()


def apply_pending_restore() -> dict | None:
    """Apply a queued restore. Must run before anything opens the DB.

    Every check (name, decryption, archive shape, SQLite integrity) runs on a
    staged copy first; live data is only touched once they all pass. The
    current DB is kept as ``backups/backup_prerestore_<ts>.db``. The request
    is always consumed, so a bad archive cannot wedge every start.
    """
    filename = pending_restore()
    if filename is None:
        return None
    RESTORE_REQUEST.unlink(missing_ok=True)

    live_db = Path(_sqlite_path())
    attachments = storage_root()
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    staging = live_db.parent / f".restore-staging-{stamp}"
    db_swapped = False
    try:
        tar_bytes = decrypt_or_raise(read_backup_bytes(filename))
        validate_archive(tar_bytes)
        extract_archive(tar_bytes, staging)
        staged_db = staging / "health.db"
        if not _integrity_ok(staged_db):
            raise ValueError("Backup database failed its integrity check")

        # Safety copy of the current DB (backup API folds in any WAL).
        if live_db.exists():
            BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
            safety = BACKUPS_DIR / f"backup_prerestore_{stamp}.db"
            src, dst = sqlite3.connect(live_db), sqlite3.connect(safety)
            with dst:
                src.backup(dst)
            src.close()
            dst.close()

        live_db.parent.mkdir(parents=True, exist_ok=True)
        os.replace(staged_db, live_db)
        db_swapped = True
        for suffix in ("-wal", "-shm"):
            Path(f"{live_db}{suffix}").unlink(missing_ok=True)

        staged_attachments = staging / "attachments"
        if staged_attachments.is_dir():
            old = attachments.with_name(f".attachments-prerestore-{stamp}")
            if attachments.exists():
                os.replace(attachments, old)
            shutil.move(str(staged_attachments), str(attachments))
            shutil.rmtree(old, ignore_errors=True)
    except (ValueError, FileNotFoundError, OSError, sqlite3.DatabaseError) as exc:
        if db_swapped:  # DB restored, attachments not — say so plainly
            logger.error("Restore of %s: database restored, attachments failed: %s", filename, exc)
            return _write_result(
                "failed", filename, error=f"Database restored, but attachments were not: {exc}"
            )
        logger.error("Restore of %s failed; live data left untouched: %s", filename, exc)
        return _write_result("failed", filename, error=str(exc))
    finally:
        shutil.rmtree(staging, ignore_errors=True)

    logger.info("Restored data from %s", filename)
    return _write_result("ok", filename)


def archive_path(filename: str) -> Path:
    """Validated archive name → its path (ValueError / FileNotFoundError)."""
    if not re.fullmatch(ARCHIVE_NAME_PATTERN, filename):
        raise ValueError("Invalid backup filename")
    path = BACKUPS_DIR / filename
    if not path.is_file():
        raise FileNotFoundError(filename)
    return path


def read_backup_bytes(filename: str) -> bytes:
    """Validated name → the archive's raw (still encrypted) bytes."""
    return archive_path(filename).read_bytes()
