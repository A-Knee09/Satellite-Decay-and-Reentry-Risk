"""Adopt the existing schema or create the initial PostgreSQL schema."""

import sqlalchemy as sa
from alembic import context, op
from sqlalchemy.dialects import postgresql

revision = "0001_current_schema"
down_revision = None
branch_labels = None
depends_on = None

TABLES = {
    "satellites",
    "decay_events",
    "spacetrack_sync_state",
    "satellite_catalog_snapshots",
    "satellite_snapshot_records",
}


def _create_schema() -> None:
    op.create_table(
        "satellites",
        sa.Column("norad_cat_id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("international_designator", sa.String(length=32)),
        sa.Column("object_name", sa.Text()),
        sa.Column("object_type", sa.String(length=64)),
        sa.Column("country", sa.String(length=64)),
        sa.Column("launch_date", sa.Date()),
        sa.Column("launch_site", sa.String(length=64)),
        sa.Column("decay_date", sa.Date()),
        sa.Column("period_minutes", sa.Float()),
        sa.Column("inclination_deg", sa.Float()),
        sa.Column("apogee_km", sa.Float()),
        sa.Column("perigee_km", sa.Float()),
        sa.Column("rcs_value", sa.Float()),
        sa.Column("rcs_size", sa.String(length=32)),
        sa.Column("current_status", sa.String(length=32)),
        sa.Column("source_payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("first_seen_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("fetched_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("norad_cat_id"),
    )
    op.create_index("ix_satellites_country", "satellites", ["country"])
    op.create_index("ix_satellites_object_type", "satellites", ["object_type"])
    op.create_index("ix_satellites_launch_date", "satellites", ["launch_date"])

    op.create_table(
        "decay_events",
        sa.Column("norad_cat_id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("decay_epoch", sa.DateTime(timezone=True), nullable=False),
        sa.Column("object_name", sa.Text()),
        sa.Column("country", sa.String(length=64)),
        sa.Column("source", sa.String(length=128)),
        sa.Column("msg_epoch", sa.DateTime(timezone=True)),
        sa.Column("source_payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("first_seen_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("fetched_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("norad_cat_id"),
    )
    op.create_index("ix_decay_events_country", "decay_events", ["country"])
    op.create_index("ix_decay_events_decay_epoch", "decay_events", ["decay_epoch"])

    op.create_table(
        "spacetrack_sync_state",
        sa.Column("feed_name", sa.String(length=32), nullable=False),
        sa.Column("last_success_at", sa.DateTime(timezone=True)),
        sa.Column("watermark", sa.DateTime(timezone=True)),
        sa.Column("records_received", sa.BigInteger(), nullable=False),
        sa.Column("last_error", sa.Text()),
        sa.PrimaryKeyConstraint("feed_name"),
    )

    op.create_table(
        "satellite_catalog_snapshots",
        sa.Column("snapshot_id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("captured_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("record_count", sa.BigInteger(), nullable=False),
        sa.PrimaryKeyConstraint("snapshot_id"),
        sa.UniqueConstraint("captured_at"),
    )

    op.create_table(
        "satellite_snapshot_records",
        sa.Column("snapshot_id", sa.BigInteger(), nullable=False),
        sa.Column("norad_cat_id", sa.BigInteger(), nullable=False),
        sa.Column("international_designator", sa.String(length=32)),
        sa.Column("object_name", sa.Text()),
        sa.Column("object_type", sa.String(length=64)),
        sa.Column("country", sa.String(length=64)),
        sa.Column("launch_date", sa.Date()),
        sa.Column("launch_site", sa.String(length=64)),
        sa.Column("decay_date", sa.Date()),
        sa.Column("period_minutes", sa.Float()),
        sa.Column("inclination_deg", sa.Float()),
        sa.Column("apogee_km", sa.Float()),
        sa.Column("perigee_km", sa.Float()),
        sa.Column("rcs_value", sa.Float()),
        sa.Column("rcs_size", sa.String(length=32)),
        sa.Column("current_status", sa.String(length=32)),
        sa.ForeignKeyConstraint(
            ["snapshot_id"],
            ["satellite_catalog_snapshots.snapshot_id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("snapshot_id", "norad_cat_id"),
    )
    op.create_index(
        "ix_snapshot_records_country", "satellite_snapshot_records", ["snapshot_id", "country"]
    )
    op.create_index(
        "ix_snapshot_records_type", "satellite_snapshot_records", ["snapshot_id", "object_type"]
    )


def upgrade() -> None:
    if not context.is_offline_mode():
        existing = TABLES.intersection(sa.inspect(op.get_bind()).get_table_names())
        if existing:
            if existing != TABLES:
                raise RuntimeError(
                    "Cannot baseline a partial Specula Orbis schema; inspect the database before migrating"
                )
            return
    _create_schema()


def downgrade() -> None:
    raise RuntimeError(
        "The initial schema migration is a protected baseline and cannot be downgraded; "
        "dropping it could delete a pre-existing production database."
    )
