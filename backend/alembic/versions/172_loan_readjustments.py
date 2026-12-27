"""accounts.loan_readjustments: the corrections of an indexed loan contract

Revision ID: 172
Revises: 171
"""

import sqlalchemy as sa

from alembic import op

revision = "172"
down_revision = "171"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("accounts", sa.Column("loan_readjustments", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("accounts", "loan_readjustments")
