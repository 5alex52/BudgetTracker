"""a subscription charge is stored in the account currency with its original figure

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-12-11 01:00:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "c3d4e5f6a7b8"
down_revision = "b2c3d4e5f6a7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Existing charges keep their own currency and amount: they are correct as they
    # are, only new charges are written in the account currency.
    op.add_column("transactions", sa.Column("service_sub_amount", sa.Float(), nullable=True))
    op.add_column("transactions", sa.Column("service_sub_currency_id", sa.String(length=3), nullable=True))


def downgrade() -> None:
    op.drop_column("transactions", "service_sub_currency_id")
    op.drop_column("transactions", "service_sub_amount")
