
"""link repositories to github connections

Revision ID: 14d2e26463cd
Revises: 3730783062bf
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '14d2e26463cd'
down_revision: Union[str, Sequence[str], None] = '3730783062bf'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


FK_NAME = "fk_repositories_github_connection_id_github_connections"


def upgrade() -> None:
    op.add_column(
        'repositories',
        sa.Column('github_connection_id', sa.Integer(), nullable=True)
    )

    op.create_index(
        'ix_repositories_github_connection_id',
        'repositories',
        ['github_connection_id'],
        unique=False
    )

    op.create_foreign_key(
        FK_NAME,
        'repositories',
        'github_connections',
        ['github_connection_id'],
        ['id']
    )


def downgrade() -> None:
    op.drop_constraint(
        FK_NAME,
        'repositories',
        type_='foreignkey'
    )

    op.drop_index(
        'ix_repositories_github_connection_id',
        table_name='repositories'
    )

    op.drop_column(
        'repositories',
        'github_connection_id'
    )
