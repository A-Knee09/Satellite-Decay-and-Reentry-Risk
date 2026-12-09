from datetime import date, datetime
from typing import Any

from sqlalchemy import BigInteger, Date, DateTime, Float, ForeignKey, Index, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base


class Satellite(Base):
    """A catalog object from SATCAT, whether active, decayed, or otherwise cataloged."""

    __tablename__ = "satellites"
    __table_args__ = (
        Index("ix_satellites_country", "country"),
        Index("ix_satellites_object_type", "object_type"),
        Index("ix_satellites_launch_date", "launch_date"),
    )

    norad_cat_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    international_designator: Mapped[str | None] = mapped_column(String(32))
    object_name: Mapped[str | None] = mapped_column(Text)
    object_type: Mapped[str | None] = mapped_column(String(64))
    country: Mapped[str | None] = mapped_column(String(64))
    launch_date: Mapped[date | None] = mapped_column(Date)
    launch_site: Mapped[str | None] = mapped_column(String(64))
    decay_date: Mapped[date | None] = mapped_column(Date)
    period_minutes: Mapped[float | None] = mapped_column(Float)
    inclination_deg: Mapped[float | None] = mapped_column(Float)
    apogee_km: Mapped[float | None] = mapped_column(Float)
    perigee_km: Mapped[float | None] = mapped_column(Float)
    rcs_value: Mapped[float | None] = mapped_column(Float)
    rcs_size: Mapped[str | None] = mapped_column(String(32))
    current_status: Mapped[str | None] = mapped_column(String(32))
    source_payload: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    first_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    fetched_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class SatelliteCatalogSnapshot(Base):
    """Manifest for a periodic local catalog snapshot."""

    __tablename__ = "satellite_catalog_snapshots"

    snapshot_id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, unique=True)
    record_count: Mapped[int] = mapped_column(BigInteger, nullable=False)
    source: Mapped[str] = mapped_column(String(32), nullable=False)


class SatelliteSnapshotRecord(Base):
    """Typed SATCAT fields retained for one object at one snapshot time."""

    __tablename__ = "satellite_snapshot_records"
    __table_args__ = (
        Index("ix_snapshot_records_country", "snapshot_id", "country"),
        Index("ix_snapshot_records_type", "snapshot_id", "object_type"),
    )

    snapshot_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("satellite_catalog_snapshots.snapshot_id", ondelete="CASCADE"),
        primary_key=True,
    )
    norad_cat_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    international_designator: Mapped[str | None] = mapped_column(String(32))
    object_name: Mapped[str | None] = mapped_column(Text)
    object_type: Mapped[str | None] = mapped_column(String(64))
    country: Mapped[str | None] = mapped_column(String(64))
    launch_date: Mapped[date | None] = mapped_column(Date)
    launch_site: Mapped[str | None] = mapped_column(String(64))
    decay_date: Mapped[date | None] = mapped_column(Date)
    period_minutes: Mapped[float | None] = mapped_column(Float)
    inclination_deg: Mapped[float | None] = mapped_column(Float)
    apogee_km: Mapped[float | None] = mapped_column(Float)
    perigee_km: Mapped[float | None] = mapped_column(Float)
    rcs_value: Mapped[float | None] = mapped_column(Float)
    rcs_size: Mapped[str | None] = mapped_column(String(32))
    current_status: Mapped[str | None] = mapped_column(String(32))


class DecayEvent(Base):
    __tablename__ = "decay_events"
    __table_args__ = (
        Index("ix_decay_events_decay_epoch", "decay_epoch"),
        Index("ix_decay_events_country", "country"),
    )

    norad_cat_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    decay_epoch: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    object_name: Mapped[str | None] = mapped_column(Text)
    country: Mapped[str | None] = mapped_column(String(64))
    source: Mapped[str | None] = mapped_column(String(128))
    msg_epoch: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source_payload: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    first_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    fetched_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )


class SyncState(Base):
    __tablename__ = "spacetrack_sync_state"

    feed_name: Mapped[str] = mapped_column(String(32), primary_key=True)
    last_success_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    watermark: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    records_received: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    last_error: Mapped[str | None] = mapped_column(Text)
