"""add_investigations

Revision ID: b4c8d1e2f304
Revises: a3f2b7c8d901
Create Date: 2026-12-31 11:20:00.000000

"""
from datetime import datetime, timezone
from typing import Sequence, Union
import uuid

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b4c8d1e2f304'
down_revision: Union[str, None] = 'a3f2b7c8d901'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'investigations',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('name', sa.String(length=200), nullable=False),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.add_column(
        'evidence_files',
        sa.Column(
            'investigation_id',
            sa.Uuid(),
            nullable=True,
            comment='Owning investigation/case folder (nullable for unassigned)',
        ),
    )
    op.create_index(
        op.f('ix_evidence_files_investigation_id'),
        'evidence_files',
        ['investigation_id'],
        unique=False,
    )
    op.create_foreign_key(
        'fk_evidence_files_investigation_id',
        'evidence_files',
        'investigations',
        ['investigation_id'],
        ['id'],
        ondelete='SET NULL',
    )

    # Seed a Default Investigation and assign any existing evidence files to it
    conn = op.get_bind()
    existing_count = conn.execute(sa.text("SELECT COUNT(*) FROM evidence_files")).scalar() or 0
    if existing_count > 0:
        default_id = uuid.uuid4()
        now = datetime.now(timezone.utc)
        conn.execute(
            sa.text(
                "INSERT INTO investigations (id, name, description, created_at, updated_at) "
                "VALUES (:id, :name, :description, :created_at, :updated_at)"
            ),
            {
                "id": default_id,
                "name": "Default Investigation",
                "description": "Auto-created project for existing evidence exhibits. Rename anytime.",
                "created_at": now,
                "updated_at": now,
            },
        )
        conn.execute(
            sa.text("UPDATE evidence_files SET investigation_id = :id WHERE investigation_id IS NULL"),
            {"id": default_id},
        )


def downgrade() -> None:
    op.drop_constraint('fk_evidence_files_investigation_id', 'evidence_files', type_='foreignkey')
    op.drop_index(op.f('ix_evidence_files_investigation_id'), table_name='evidence_files')
    op.drop_column('evidence_files', 'investigation_id')
    op.drop_table('investigations')
