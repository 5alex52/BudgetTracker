"""transfer fee: an optional figure on a transfer and its own expense record

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d4e5f6
Create Date: 2026-12-11 00:00:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "b2c3d4e5f6a7"
down_revision = "a1b2c3d4e5f6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Empty for existing transfers: none of them recorded a fee, so every account
    # balance already matches reality.
    op.add_column("transactions", sa.Column("transfer_fee", sa.Float(), nullable=True))
    op.add_column("transactions", sa.Column("fee_for_transaction_id", sa.Integer(), nullable=True))
    op.create_index(
        op.f("transactions_fee_for_transaction_id_idx"),
        "transactions",
        ["fee_for_transaction_id"],
        unique=False,
    )
    op.create_foreign_key(
        op.f("transactions_fee_for_transaction_id_fkey"),
        "transactions",
        "transactions",
        ["fee_for_transaction_id"],
        ["id"],
        ondelete="CASCADE",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("transactions_fee_for_transaction_id_fkey"), "transactions", type_="foreignkey")
    op.drop_index(op.f("transactions_fee_for_transaction_id_idx"), table_name="transactions")
    op.drop_column("transactions", "fee_for_transaction_id")
    op.drop_column("transactions", "transfer_fee")
