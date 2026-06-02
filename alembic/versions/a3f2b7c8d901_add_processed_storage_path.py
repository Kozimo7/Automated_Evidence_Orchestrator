"""add_processed_storage_path

Revision ID: a3f2b7c8d901
Revises: 141ff024764c
Create Date: 2026-06-01 17:25:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a3f2b7c8d901'
down_revision: Union[str, None] = '141ff024764c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'evidence_files',
        sa.Column(
            'processed_storage_path',
            sa.String(length=1000),
            nullable=True,
            comment='Storage key/path for the processed JSON output',
        ),
    )


def downgrade() -> None:
    op.drop_column('evidence_files', 'processed_storage_path')
