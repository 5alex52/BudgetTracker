"""currency rate source and pull timestamp

Revision ID: a1b2c3d4e5f6
Revises: f7a8b9c0d1e2
Create Date: 2026-12-10 00:00:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "a1b2c3d4e5f6"
down_revision = "f7a8b9c0d1e2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Empty for the existing rows: their rates were seeded by hand, so there is no
    # source to credit and no pull time to show until the first daily sync runs.
    op.add_column("currencies", sa.Column("rate_source", sa.String(length=64), nullable=True))
    op.add_column("currencies", sa.Column("rate_updated_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("currencies", "rate_updated_at")
    op.drop_column("currencies", "rate_source")
