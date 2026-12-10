"""default reporting period stores a picker preset, not day/week/month

Revision ID: e6f7a8b9c0d1
Revises: c3d4e5f6a7b8
Create Date: 2026-12-11 02:00:00.000000
"""

import sqlalchemy as sa
from alembic import op

revision = "e6f7a8b9c0d1"
down_revision = "c3d4e5f6a7b8"
branch_labels = None
depends_on = None

#: The three old values map to the preset that meant the same thing
UPGRADE = """
update users set default_period = case default_period
    when 'day' then 'today'
    when 'week' then 'thisWeek'
    when 'month' then 'thisMonth'
    else 'thisMonth'
end
where default_period is null or default_period in ('day', 'week', 'month')
"""

DOWNGRADE = """
update users set default_period = case default_period
    when 'today' then 'day'
    when 'thisWeek' then 'week'
    else 'month'
end
"""


def upgrade() -> None:
    op.alter_column(
        "users",
        "default_period",
        existing_type=sa.String(length=8),
        type_=sa.String(length=24),
        existing_nullable=True,
    )
    op.execute(UPGRADE)


def downgrade() -> None:
    # The longer preset names do not fit the old column: everything collapses to
    # "month", which is what a user of the old UI could have chosen as well.
    op.execute(DOWNGRADE)
    op.alter_column(
        "users",
        "default_period",
        existing_type=sa.String(length=24),
        type_=sa.String(length=8),
        existing_nullable=True,
    )
