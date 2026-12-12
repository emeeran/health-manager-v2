"""Refresh-token families (revoke the whole family on replay).

Existence-guarded per migration discipline. Existing tokens each become
their own family (family_id = id), so live sessions keep working.

Revision ID: fd4e5f6a7b8c
Revises: fc3d4e5f6a7b
Create Date: 2026-12-12

"""

import sqlalchemy as sa
from alembic import op

revision = "fd4e5f6a7b8c"
down_revision = "fc3d4e5f6a7b"
branch_labels = None
depends_on = None

INDEX = "ix_refresh_tokens_family_id"


def _inspector():
    return sa.inspect(op.get_bind())


def upgrade() -> None:
    if "family_id" not in {c["name"] for c in _inspector().get_columns("refresh_tokens")}:
        op.add_column("refresh_tokens", sa.Column("family_id", sa.Uuid(), nullable=True))
        op.execute("UPDATE refresh_tokens SET family_id = id WHERE family_id IS NULL")
    if INDEX not in {i["name"] for i in _inspector().get_indexes("refresh_tokens")}:
        op.create_index(INDEX, "refresh_tokens", ["family_id"])


def downgrade() -> None:
    if INDEX in {i["name"] for i in _inspector().get_indexes("refresh_tokens")}:
        op.drop_index(INDEX, table_name="refresh_tokens")
    if "family_id" in {c["name"] for c in _inspector().get_columns("refresh_tokens")}:
        with op.batch_alter_table("refresh_tokens") as batch:
            batch.drop_column("family_id")
