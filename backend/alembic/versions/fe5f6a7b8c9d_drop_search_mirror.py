"""Drop the unused cross-member search index.

`search_mirror` and the lazily-created `search_fts` FTS5 table held a
plaintext digest of health records beside the encrypted columns, and no
client used them. Existence-guarded per migration discipline. Dropping an
FTS5 virtual table also drops its shadow tables. Downgrade does not
recreate them (the feature's code is gone).

Revision ID: fe5f6a7b8c9d
Revises: fd4e5f6a7b8c
Create Date: 2026-12-12

"""

import sqlalchemy as sa
from alembic import op

revision = "fe5f6a7b8c9d"
down_revision = "fd4e5f6a7b8c"
branch_labels = None
depends_on = None


def upgrade() -> None:
    tables = set(sa.inspect(op.get_bind()).get_table_names())
    if "search_fts" in tables:
        op.execute("DROP TABLE search_fts")
    if "search_mirror" in tables:
        op.drop_table("search_mirror")


def downgrade() -> None:
    pass
