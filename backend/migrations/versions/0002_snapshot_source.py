"""Track how each catalog snapshot was captured."""

import sqlalchemy as sa
from alembic import op

revision = "0002_snapshot_source"
down_revision = "0001_current_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "satellite_catalog_snapshots",
        sa.Column("source", sa.String(length=32), nullable=True),
    )
    op.execute(
        "UPDATE satellite_catalog_snapshots SET source = 'legacy' WHERE source IS NULL"
    )
    op.alter_column("satellite_catalog_snapshots", "source", nullable=False)


def downgrade() -> None:
    op.drop_column("satellite_catalog_snapshots", "source")
