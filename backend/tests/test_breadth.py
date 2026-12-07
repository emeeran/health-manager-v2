"""Phase 7: 2FA, share links, backup/restore pipeline, chat SSE."""

import json


# ── 2FA ───────────────────────────────────────────────────────────────


# ── Share links ───────────────────────────────────────────────────────


# ── Backup / restore ──────────────────────────────────────────────────


async def test_backup_create_list_download(auth_client, tmp_path, monkeypatch):
    from app.services import backup_service

    monkeypatch.setattr(backup_service, "BACKUPS_DIR", tmp_path)
    import app.routers.backup as backup_router

    monkeypatch.setattr(backup_router, "backup_service", backup_service)

    await auth_client.post("/api/v1/members", json={"name": "Asha"})
    created = await auth_client.post("/api/v1/backup/create")
    assert created.status_code == 200, created.text
    filename = created.json()["filename"]
    assert filename.startswith("backup_") and filename.endswith(".enc")

    listing = (await auth_client.get("/api/v1/backup/list")).json()
    assert [b["filename"] for b in listing] == [filename]

    download = await auth_client.get(f"/api/v1/backup/download/{filename}")
    assert download.status_code == 200
    # The endpoint serves the already-decrypted archive; validate directly.
    backup_service.validate_archive(download.content)

    # Traversal and unknown names rejected. (FastAPI normalizes "../" in
    # the URL before routing, so a traversal can surface as 404 too.)
    traversal = await auth_client.get("/api/v1/backup/download/../../etc/passwd")
    assert traversal.status_code in (400, 404)
    assert (
        await auth_client.get("/api/v1/backup/download/backup_20990101_000000.tar.gz.enc")
    ).status_code == 404


async def test_restore_request_and_script(tmp_path, monkeypatch):
    """The full privileged pipeline, env-overridden: app writes request →
    restore-archive.sh swaps the DB."""
    import os
    import subprocess
    import tarfile
    import io
    import sqlite3

    from app.core.encryption import encrypt_bytes
    from app.services import backup_service

    data_dir = tmp_path / "data"
    backups = data_dir / "backups"
    backups.mkdir(parents=True)

    # Live "old" DB + attachments.
    old_db = data_dir / "health.db"
    conn = sqlite3.connect(old_db)
    conn.execute("CREATE TABLE marker (v TEXT)")
    conn.execute("INSERT INTO marker VALUES ('old')")
    conn.commit()
    conn.close()
    att = data_dir / "attachments" / "files" / "ab"
    att.mkdir(parents=True)
    (att / "abc.txt").write_text("attachment-contents")

    # Build a backup containing a "new" DB + attachments, encrypted.
    new_db = tmp_path / "new.db"
    conn = sqlite3.connect(new_db)
    conn.execute("CREATE TABLE marker (v TEXT)")
    conn.execute("INSERT INTO marker VALUES ('new')")
    conn.commit()
    conn.close()
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        raw = new_db.read_bytes()
        info = tarfile.TarInfo(name="health.db")
        info.size = len(raw)
        tar.addfile(info, io.BytesIO(raw))
        att_tar = tarfile.TarInfo(name="attachments/files/ab/abc.txt")
        content = b"restored-attachment"
        att_tar.size = len(content)
        tar.addfile(att_tar, io.BytesIO(content))
    archive = backups / "backup_20260101_000000.tar.gz.enc"
    archive.write_bytes(encrypt_bytes(buf.getvalue()))

    # The app-side request (same validation the endpoint runs).
    monkeypatch.setattr(backup_service, "BACKUPS_DIR", backups)
    monkeypatch.setattr(backup_service, "RESTORE_REQUEST", data_dir / ".restore-request")
    backup_service.request_restore(archive.name)

    # Run the root pipeline unprivileged via env overrides.
    from pathlib import Path

    script = str(Path(__file__).resolve().parents[2] / "scripts" / "restore-archive.sh")
    # A real `systemctl <verb> <unit>` hits polkit (manage-units needs auth)
    # and pops an authentication dialog, so intercept it and record calls.
    shim_bin = tmp_path / "bin"
    shim_bin.mkdir()
    calls = tmp_path / "systemctl.calls"
    shim = shim_bin / "systemctl"
    shim.write_text(f'#!/bin/sh\necho "$*" >> "{calls}"\n')
    shim.chmod(0o755)
    env = {
        **os.environ,
        "PATH": f"{shim_bin}:{os.environ['PATH']}",
        "DATA_DIR": str(data_dir),
        "APP_SVC": "not-a-real-service",
        "CADDY_SVC": "",
        "APP_USER": str(os.getuid()),
        "CONFIG_ENV": str(tmp_path / "config.env"),
    }
    from app.core.config import get_settings

    (tmp_path / "config.env").write_text(f"ENCRYPTION_KEY={get_settings().ENCRYPTION_KEY}\n")
    proc = subprocess.run(["bash", script], env=env, capture_output=True, text=True)
    assert proc.returncode == 0, proc.stderr

    # DB swapped, attachments restored, request consumed, result written.
    conn = sqlite3.connect(old_db)
    value = conn.execute("SELECT v FROM marker").fetchone()[0]
    conn.close()
    assert value == "new"
    assert (data_dir / "attachments" / "files" / "ab" / "abc.txt").read_text() == (
        "restored-attachment"
    )
    assert json.loads((data_dir / ".restore-result").read_text())["status"] == "ok"
    assert not (data_dir / ".restore-request").exists()
    # Service quiesced around the swap, and never prompting polkit.
    assert calls.read_text().splitlines() == [
        "--no-ask-password stop not-a-real-service",
        "--no-ask-password start not-a-real-service",
    ]

    # A traversal attempt must fail without touching anything.
    (data_dir / ".restore-request").write_text("../../etc/passwd\n")
    proc = subprocess.run(["bash", script], env=env, capture_output=True, text=True)
    assert proc.returncode != 0
    assert json.loads((data_dir / ".restore-result").read_text())["status"] == "failed"


# ── Chat ──────────────────────────────────────────────────────────────


    # Member context injection: the provider saw Metformin.
    # (FakeChatProvider ignores prompts, so verify via a recorded fake.)
    # — covered below by test_chat_injects_member_context.


async def test_backups_require_instance_admin(auth_client, tmp_path, monkeypatch):
    """Archives hold every household's data: only the first (admin) account
    may create, list, download or request a restore."""
    import httpx

    from app.main import app
    from app.services import backup_service

    monkeypatch.setattr(backup_service, "BACKUPS_DIR", tmp_path)
    me = (await auth_client.get("/api/v1/auth/me")).json()
    assert me["role"] == "admin"  # first account on the instance

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as other:
        reg = await other.post(
            "/api/v1/auth/register", json={"username": "second", "password": "Password1!"}
        )
        assert reg.json()["role"] == "user"
        assert (await other.post("/api/v1/backup/create")).status_code == 403
        assert (await other.get("/api/v1/backup/list")).status_code == 403
        assert (
            await other.get("/api/v1/backup/download/backup_20260101_000000.tar.gz.enc")
        ).status_code == 403
        assert (
            await other.post(
                "/api/v1/backup/restore-request",
                json={"filename": "backup_20260101_000000.tar.gz.enc"},
            )
        ).status_code == 403
