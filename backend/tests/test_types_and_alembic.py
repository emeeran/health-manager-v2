"""EncryptedText round-trips and alembic baseline discipline."""

import os
import tempfile
from datetime import date

from sqlalchemy import select, text

from app.models import FamilyMember, HealthRecord, Household


async def test_encrypted_text_roundtrip(auth_client, session_factory):
    async with session_factory() as db:
        household = (await db.execute(select(Household))).scalars().first()
        member = FamilyMember(household_id=household.id, name="EncTest")
        db.add(member)
        await db.flush()  # assign member.id
        record = HealthRecord(
            member_id=member.id,
            record_type="doctor_visit",
            record_date=date(2026, 1, 15),
            diagnosis="type 2 diabetes mellitus",
            clinical_data='{"finding": "confidential-xyz"}',
        )
        db.add(record)
        await db.commit()
        record_id = record.id

    # Raw storage must be ciphertext — plaintext never on disk in the column.
    async with session_factory() as db:
        raws = (await db.execute(text("SELECT diagnosis FROM health_records"))).scalars().all()
        assert raws and all("diabetes" not in r and r.startswith("gAAAA") for r in raws)

    # ORM reads decrypt transparently.
    async with session_factory() as db:
        loaded = await db.get(HealthRecord, record_id)
        assert loaded.diagnosis == "type 2 diabetes mellitus"
        assert loaded.clinical_data == '{"finding": "confidential-xyz"}'


async def test_encrypted_text_none_and_empty_pass_through(session_factory):
    from app.models.types import EncryptedText

    col = EncryptedText()
    assert col.process_bind_param(None, None) is None
    assert col.process_bind_param("", None) == ""
    assert col.process_result_value(None, None) is None
    assert col.process_result_value("", None) == ""


async def test_alembic_upgrade_head_is_idempotent():
    """Boot discipline: upgrade head twice on a fresh DB must not raise."""
    from alembic import command
    from alembic.config import Config

    with tempfile.TemporaryDirectory() as tmp:
        db_path = os.path.join(tmp, "alembic_test.db")
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        cfg = Config(os.path.join(root, "alembic.ini"))
        cfg.set_main_option("script_location", os.path.join(root, "alembic"))
        cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path}")
        command.upgrade(cfg, "head")
        command.upgrade(cfg, "head")  # second run must be a no-op

        # All expected tables exist after the baseline.
        import sqlite3

        conn = sqlite3.connect(db_path)
        tables = {
            row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
        }
        conn.close()
        expected = {
            "users",
            "households",
            "family_members",
            "refresh_tokens",
            "health_records",
            "attachments",
            "medications",
            "lab_results",
            "vital_measurements",
            "allergies",
            "condition_episodes",
        }
        assert expected <= tables


async def test_debloat_migration_drops_removed_features():
    """fa1b2c3d4e5f removes tables/columns of removed features from a DB at
    the previous head and strips AI keys from household settings."""
    import json
    import sqlite3
    import uuid

    from alembic import command
    from alembic.config import Config

    with tempfile.TemporaryDirectory() as tmp:
        db_path = os.path.join(tmp, "debloat.db")
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        cfg = Config(os.path.join(root, "alembic.ini"))
        cfg.set_main_option("script_location", os.path.join(root, "alembic"))
        cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path}")
        command.upgrade(cfg, "e8f9a0b1c2d3")

        conn = sqlite3.connect(db_path)
        cols = lambda t: {r[1] for r in conn.execute(f'pragma table_info("{t}")')}  # noqa: E731
        assert "totp_enabled" in cols("users")
        assert "confidentiality_level" in cols("health_records")
        hid = uuid.uuid4().hex
        settings = {
            "primary_provider": "auto",
            "providers": [],
            "order": [],
            "backup_schedule": "weekly",
        }
        conn.execute(
            "INSERT INTO households (id, name, primary_user_id, settings_json)"
            " VALUES (?, ?, ?, ?)",
            (hid, "H", uuid.uuid4().hex, json.dumps(settings)),
        )
        conn.commit()
        conn.close()

        command.upgrade(cfg, "head")
        command.upgrade(cfg, "head")  # idempotent

        conn = sqlite3.connect(db_path)
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        for gone in ("verifications", "share_links", "app_secrets", "crawler_drugs", "vaccinations"):
            assert gone not in tables
        assert not {"totp_secret", "totp_enabled", "backup_codes"} & cols("users")
        assert not {"cloud_ai_consent", "web_factcheck_consent"} & cols("family_members")
        assert "confidentiality_level" not in cols("health_records")
        (raw,) = conn.execute("SELECT settings_json FROM households WHERE id = ?", (hid,)).fetchone()
        assert json.loads(raw) == {"backup_schedule": "weekly"}
        conn.close()



def test_upgrade_from_v2_0_0_matches_models():
    """A model change without a migration fails here.

    The baseline migration is a create_all of the *current* models, so a fresh
    DB always matches them and can't reveal drift. Existing installs can:
    start from the frozen v2.0.0 schema, upgrade to head, then `alembic check`
    — a column added to a model without a migration shows up as a diff.
    """
    import sqlite3
    from pathlib import Path

    from alembic import command
    from alembic.config import Config

    root = Path(__file__).resolve().parents[1]
    snapshot = (Path(__file__).parent / "fixtures" / "schema_v2.0.0.sql").read_text()
    with tempfile.TemporaryDirectory() as tmp:
        db_path = os.path.join(tmp, "v2_0_0.db")
        with sqlite3.connect(db_path) as conn:
            conn.executescript(snapshot)
        cfg = Config(str(root / "alembic.ini"))
        cfg.set_main_option("script_location", str(root / "alembic"))
        cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path}")
        command.upgrade(cfg, "head")
        command.check(cfg)  # raises AutoGenerateDiffsDetected on drift
