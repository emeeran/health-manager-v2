"""Debloat cleanup: drop tables/columns of removed features.

Removed features: AI (verifications, insights, health alerts, chat,
provider keys, drug catalogs), 2FA, share links, web push, security audit,
household invitations, insurance, growth milestones, vaccinations,
preventive care, symptoms. Also drops record confidentiality levels
(meaningless without household roles) and the AI keys inside
households.settings_json.

Existence-guarded per migration discipline. Data in these tables is not
recoverable by downgrade — downgrade only restores the dropped columns.

Revision ID: fa1b2c3d4e5f
Revises: e8f9a0b1c2d3
Create Date: 2026-12-07

"""

import json

import sqlalchemy as sa
from alembic import op

revision = "fa1b2c3d4e5f"
down_revision = "e8f9a0b1c2d3"
branch_labels = None
depends_on = None

DROPPED_TABLES = (
    "app_secrets",
    "conversations",
    "messages",
    "crawler_drugs",
    "local_drugs",
    "health_alerts",
    "household_invitations",
    "insights",
    "insurance_claims",
    "insurance_policies",
    "milestone_achievements",
    "preventive_dismissals",
    "push_subscriptions",
    "security_audit",
    "share_links",
    "symptom_entries",
    "vaccinations",
    "verifications",
)

DROPPED_COLUMNS = {
    "users": ("totp_secret", "totp_enabled", "backup_codes"),
    "family_members": ("cloud_ai_consent", "web_factcheck_consent"),
    "health_records": ("confidentiality_level",),
}

AI_SETTINGS_KEYS = ("primary_provider", "providers", "order")


def _has_table(bind, table: str) -> bool:
    return sa.inspect(bind).has_table(table)


def _columns(bind, table: str) -> set[str]:
    return {c["name"] for c in sa.inspect(bind).get_columns(table)}


def _indexes(bind, table: str) -> dict[str, list[str]]:
    return {
        ix["name"]: list(ix["column_names"])
        for ix in sa.inspect(bind).get_indexes(table)
        if ix.get("name")
    }


def upgrade() -> None:
    bind = op.get_bind()

    for table in DROPPED_TABLES:
        if _has_table(bind, table):
            op.drop_table(table)

    for table, columns in DROPPED_COLUMNS.items():
        if not _has_table(bind, table):
            continue
        present = _columns(bind, table)
        for name, cols in _indexes(bind, table).items():
            if any(col in columns for col in cols):
                op.drop_index(name, table_name=table)
        for column in columns:
            if column in present:
                # SQLite >= 3.35 drops plain columns in place (no table copy).
                op.execute(sa.text(f'ALTER TABLE "{table}" DROP COLUMN "{column}"'))

    if _has_table(bind, "households") and "settings_json" in _columns(bind, "households"):
        rows = bind.execute(
            sa.text("SELECT id, settings_json FROM households WHERE settings_json IS NOT NULL")
        ).fetchall()
        for household_id, raw in rows:
            try:
                settings = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(settings, dict):
                continue
            cleaned = {k: v for k, v in settings.items() if k not in AI_SETTINGS_KEYS}
            if cleaned != settings:
                bind.execute(
                    sa.text("UPDATE households SET settings_json = :s WHERE id = :id"),
                    {"s": json.dumps(cleaned) if cleaned else None, "id": household_id},
                )


def downgrade() -> None:
    bind = op.get_bind()
    user_cols = _columns(bind, "users")
    if "totp_secret" not in user_cols:
        op.add_column("users", sa.Column("totp_secret", sa.Text(), nullable=True))
    if "totp_enabled" not in user_cols:
        op.add_column(
            "users",
            sa.Column("totp_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        )
    if "backup_codes" not in user_cols:
        op.add_column("users", sa.Column("backup_codes", sa.Text(), nullable=True))
    member_cols = _columns(bind, "family_members")
    if "cloud_ai_consent" not in member_cols:
        op.add_column(
            "family_members",
            sa.Column("cloud_ai_consent", sa.Boolean(), nullable=False, server_default=sa.true()),
        )
    if "web_factcheck_consent" not in member_cols:
        op.add_column(
            "family_members",
            sa.Column(
                "web_factcheck_consent", sa.Boolean(), nullable=False, server_default=sa.false()
            ),
        )
    if "confidentiality_level" not in _columns(bind, "health_records"):
        op.add_column(
            "health_records",
            sa.Column(
                "confidentiality_level",
                sa.String(16),
                nullable=False,
                server_default="household",
            ),
        )
        op.create_index(
            "ix_health_records_confidentiality_level",
            "health_records",
            ["confidentiality_level"],
        )
