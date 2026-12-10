
"""add repository risk profile fields

Revision ID: ccfb0a551005
Revises: bd20ebe04f51
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'ccfb0a551005'
down_revision: Union[str, Sequence[str], None] = 'bd20ebe04f51'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'repositories',
        sa.Column(
            'asset_criticality_score',
            sa.Float(),
            nullable=False,
            server_default=sa.text("50.0")
        )
    )

    op.add_column(
        'repositories',
        sa.Column(
            'exposure_score',
            sa.Float(),
            nullable=False,
            server_default=sa.text("50.0")
        )
    )

    # Remove database defaults after existing rows are populated.
    op.alter_column(
        'repositories',
        'asset_criticality_score',
        server_default=None
    )

    op.alter_column(
        'repositories',
        'exposure_score',
        server_default=None
    )


def downgrade() -> None:
    op.drop_column('repositories', 'exposure_score')
    op.drop_column('repositories', 'asset_criticality_score')
