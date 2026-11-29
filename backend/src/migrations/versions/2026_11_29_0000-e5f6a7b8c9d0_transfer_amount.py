"""transfer amount for cross-currency transfers

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-11-29 00:00:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "e5f6a7b8c9d0"
down_revision = "d4e5f6a7b8c9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Empty for existing transfers: their credited amount keeps being the
    # converted one, which is what they did before.
    op.add_column("transactions", sa.Column("transfer_amount", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column("transactions", "transfer_amount")
