"""Condition tracked lab tests.

Existence-guarded per migration discipline.

Revision ID: fc3d4e5f6a7b
Revises: fb2c3d4e5f6a
Create Date: 2026-12-07

"""

import sqlalchemy as sa
from alembic import op

revision = "fc3d4e5f6a7b"
down_revision = "fb2c3d4e5f6a"
branch_labels = None
depends_on = None


def _columns() -> set[str]:
    return {c["name"] for c in sa.inspect(op.get_bind()).get_columns("condition_episodes")}


def upgrade() -> None:
    if "tracked_labs" not in _columns():
        op.add_column("condition_episodes", sa.Column("tracked_labs", sa.Text(), nullable=True))


def downgrade() -> None:
    if "tracked_labs" in _columns():
        op.drop_column("condition_episodes", "tracked_labs")
