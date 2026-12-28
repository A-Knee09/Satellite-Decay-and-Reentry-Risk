"""Daily Space-Track SATCAT and decay ingestion into PostgreSQL."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
import math

import requests
from rich.console import Console
from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert

from src.database import SessionLocal, settings
from src.models import (
    DecayEvent,
    Satellite,
    SatelliteCatalogSnapshot,
    SatelliteSnapshotRecord,
    SyncState,
)

API_BASE_URL = "https://www.space-track.org"
CATALOG_SNAPSHOT_INTERVAL = timedelta(days=7)
SNAPSHOT_FIELDS = (
    "norad_cat_id",
    "international_designator",
    "object_name",
    "object_type",
    "country",
    "launch_date",
    "launch_site",
    "decay_date",
    "period_minutes",
    "inclination_deg",
    "apogee_km",
    "perigee_km",
    "rcs_value",
    "rcs_size",
    "current_status",
)
console = Console()


def _required_credentials() -> tuple[str, str]:
    if not settings.spacetrack_username or not settings.spacetrack_password:
        raise RuntimeError("Set SPACETRACK_USERNAME and SPACETRACK_PASSWORD in .env")
    return settings.spacetrack_username, settings.spacetrack_password


def _datetime(value) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed


def _date(value) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def _number(value) -> float | None:
    try:
        number = float(value) if value not in (None, "") else None
        return number if number is None or math.isfinite(number) else None
    except (TypeError, ValueError):
        return None


def _integer(value) -> int | None:
    try:
        return int(value) if value not in (None, "") else None
    except (TypeError, ValueError):
        return None


def _open_session() -> requests.Session:
    username, password = _required_credentials()
    session = requests.Session()
    response = session.post(
        f"{API_BASE_URL}/ajaxauth/login",
        data={"identity": username, "password": password},
        timeout=30,
    )
    response.raise_for_status()
    return session


def _get_json(session: requests.Session, url: str) -> list[dict]:
    response = session.get(url, timeout=(15, 180))
    response.raise_for_status()
    if "html" in response.headers.get("Content-Type", "").lower():
        raise RuntimeError("Space-Track returned HTML instead of JSON; check login/session")
    result = response.json()
    if not isinstance(result, list):
        raise RuntimeError("Space-Track response was not a JSON list")
    return result


def fetch_satellites(session: requests.Session) -> list[dict]:
    # General catalog: do not filter SATCAT to objects with a decay date.
    url = f"{API_BASE_URL}/basicspacedata/query/class/satcat/format/json"
    return _get_json(session, url)


def fetch_decays(session: requests.Session, *, initial_import: bool) -> list[dict]:
    criteria = "DECAY_EPOCH/>>1990-01-01" if initial_import else "MSG_EPOCH/%3Enow-1"
    url = f"{API_BASE_URL}/basicspacedata/query/class/decay/{criteria}/format/json"
    return _get_json(session, url)


def _satellite_values(row: dict) -> dict | None:
    norad_id = _integer(row.get("NORAD_CAT_ID"))
    if norad_id is None:
        return None
    return {
        "norad_cat_id": norad_id,
        "international_designator": row.get("INTLDES"),
        "object_name": row.get("SATNAME") or row.get("OBJECT_NAME"),
        "object_type": row.get("OBJECT_TYPE"),
        "country": row.get("COUNTRY"),
        "launch_date": _date(row.get("LAUNCH")),
        "launch_site": row.get("SITE"),
        "decay_date": _date(row.get("DECAY")),
        "period_minutes": _number(row.get("PERIOD")),
        "inclination_deg": _number(row.get("INCLINATION")),
        "apogee_km": _number(row.get("APOGEE")),
        "perigee_km": _number(row.get("PERIGEE")),
        "rcs_value": _number(row.get("RCSVALUE")),
        "rcs_size": row.get("RCS_SIZE"),
        "current_status": row.get("CURRENT"),
        "source_payload": row,
    }


def _decay_values(row: dict) -> dict | None:
    norad_id = _integer(row.get("NORAD_CAT_ID"))
    decay_epoch = _datetime(row.get("DECAY_EPOCH"))
    if norad_id is None or decay_epoch is None:
        return None
    return {
        "norad_cat_id": norad_id,
        "decay_epoch": decay_epoch,
        "object_name": row.get("OBJECT_NAME"),
        "country": row.get("COUNTRY"),
        "source": row.get("SOURCE"),
        "msg_epoch": _datetime(row.get("MSG_EPOCH")),
        "source_payload": row,
    }


def _upsert(session, model, rows: list[dict], key) -> int:
    # Space-Track can return multiple decay messages for the same NORAD ID.
    # PostgreSQL cannot update the same conflict target twice in one INSERT,
    # so reduce each batch to one row per primary key before issuing upserts.
    deduplicated: dict[int, dict] = {}
    for row in rows:
        value = key(row)
        if value is None:
            continue
        norad_cat_id = value["norad_cat_id"]
        previous = deduplicated.get(norad_cat_id)
        if previous is None:
            deduplicated[norad_cat_id] = value
            continue

        previous_epoch = previous.get("msg_epoch")
        current_epoch = value.get("msg_epoch")
        # Keep the newest message for decay feeds. For SATCAT (which has no
        # message epoch), the last occurrence in the response wins.
        if (current_epoch is None and previous_epoch is None) or (
            current_epoch is not None
            and (previous_epoch is None or current_epoch >= previous_epoch)
        ):
            deduplicated[norad_cat_id] = value

    values = list(deduplicated.values())
    if not values:
        return 0
    # Chunk large SATCAT result sets to keep statement and memory sizes bounded.
    for start in range(0, len(values), 1000):
        chunk = values[start : start + 1000]
        stmt = insert(model).values(chunk)
        updates = {
            column.name: getattr(stmt.excluded, column.name)
            for column in model.__table__.columns
            if column.name not in ("norad_cat_id", "first_seen_at")
        }
        updates["fetched_at"] = datetime.now(timezone.utc)
        update_condition = None
        if model is DecayEvent:
            update_condition = or_(
                DecayEvent.msg_epoch.is_(None),
                stmt.excluded.msg_epoch >= DecayEvent.msg_epoch,
            )
        session.execute(
            stmt.on_conflict_do_update(
                index_elements=["norad_cat_id"], set_=updates, where=update_condition
            )
        )
    return len(values)


def _current_state(session, feed_name: str) -> SyncState | None:
    return session.get(SyncState, feed_name)


def _write_snapshot(session, rows: list[dict], captured_at: datetime, source: str) -> int:
    unique: dict[int, dict] = {}
    for row in rows:
        value = _satellite_values(row) if "NORAD_CAT_ID" in row else row
        if value is None:
            continue
        unique[value["norad_cat_id"]] = {field: value.get(field) for field in SNAPSHOT_FIELDS}

    snapshot = SatelliteCatalogSnapshot(
        captured_at=captured_at,
        record_count=len(unique),
        source=source,
    )
    session.add(snapshot)
    session.flush()
    values = [{"snapshot_id": snapshot.snapshot_id, **value} for value in unique.values()]
    for start in range(0, len(values), 1000):
        session.execute(insert(SatelliteSnapshotRecord).values(values[start : start + 1000]))
    return len(values)


def _current_catalog_snapshot_rows(session) -> list[dict]:
    return [
        {field: getattr(satellite, field) for field in SNAPSHOT_FIELDS}
        for satellite in session.scalars(select(Satellite)).all()
    ]


def _record_sync_failure(feed_names: list[str], error: Exception) -> None:
    with SessionLocal.begin() as session:
        for feed_name in feed_names:
            state = _current_state(session, feed_name) or SyncState(feed_name=feed_name)
            state.last_error = type(error).__name__
            session.add(state)


def main() -> None:
    console.print("Checking the database for the previous Space-Track sync...")
    now = datetime.now(timezone.utc)
    minimum_interval = timedelta(hours=settings.spacetrack_min_sync_interval_hours)
    with SessionLocal() as session:
        decay_state = _current_state(session, "decay")
        satcat_state = _current_state(session, "satcat")
        latest_snapshot_at = session.scalar(select(func.max(SatelliteCatalogSnapshot.captured_at)))
        decay_last_success = decay_state.last_success_at if decay_state else None
        decay_due = (
            decay_last_success is None or now - decay_last_success >= minimum_interval
        )
        satcat_due = (
            (satcat_state is None or satcat_state.last_success_at is None
             or now - satcat_state.last_success_at >= minimum_interval)
        )
        snapshot_due = latest_snapshot_at is None or (
            satcat_state is not None
            and satcat_state.last_success_at is not None
            and satcat_state.last_success_at - latest_snapshot_at >= CATALOG_SNAPSHOT_INTERVAL
        )

    if not decay_due and not satcat_due and not snapshot_due:
        console.print("Both feeds are current and the weekly catalog snapshot is up to date; skipping")
        return

    attempted_feeds = [name for name, due in (("satcat", satcat_due), ("decay", decay_due)) if due]
    try:
        if decay_due or satcat_due:
            console.print("Signing in to Space-Track...")
            with _open_session() as session_http:
                satellite_rows, decay_rows = [], []
                if satcat_due:
                    console.print("Downloading the Space-Track satellite catalog...")
                    satellite_rows = fetch_satellites(session_http)
                if decay_due:
                    console.print("Downloading Space-Track decay records...")
                    decay_rows = fetch_decays(session_http, initial_import=decay_last_success is None)
        else:
            satellite_rows, decay_rows = [], []
        if satcat_due and not satellite_rows:
            raise RuntimeError("Space-Track returned an empty SATCAT feed; refusing to mark it synced or snapshot it")

        console.print(
            f"Writing {len(satellite_rows):,} catalog rows and "
            f"{len(decay_rows):,} decay rows to PostgreSQL..."
        )
        with SessionLocal.begin() as session:
            if satcat_due:
                received = _upsert(session, Satellite, satellite_rows, _satellite_values)
                if snapshot_due:
                    captured_at = datetime.now(timezone.utc)
                    snapshot_count = _write_snapshot(session, satellite_rows, captured_at, "satcat_feed")
                else:
                    snapshot_count = 0
                state = _current_state(session, "satcat") or SyncState(feed_name="satcat")
                state.last_success_at = captured_at if snapshot_count else datetime.now(timezone.utc)
                state.records_received = received
                state.last_error = None
                session.add(state)
            elif snapshot_due and satcat_state and satcat_state.last_success_at:
                snapshot_count = _write_snapshot(
                    session,
                    _current_catalog_snapshot_rows(session),
                    satcat_state.last_success_at,
                    "database_baseline",
                )
            else:
                snapshot_count = 0
            if decay_due:
                received = _upsert(session, DecayEvent, decay_rows, _decay_values)
                valid = [value for row in decay_rows if (value := _decay_values(row)) is not None]
                newest = max((row["msg_epoch"] for row in valid if row["msg_epoch"]), default=None)
                state = _current_state(session, "decay") or SyncState(feed_name="decay")
                state.last_success_at = datetime.now(timezone.utc)
                state.watermark = max(state.watermark, newest) if state.watermark and newest else (newest or state.watermark)
                state.records_received = received
                state.last_error = None
                session.add(state)
    except Exception as exc:
        _record_sync_failure(attempted_feeds, exc)
        raise

    if snapshot_due and not satcat_due and not decay_due:
        console.print(f"Stored a baseline catalog snapshot with {snapshot_count} SATCAT records")
    else:
        console.print(
            f"Synced {len(satellite_rows)} SATCAT rows and {len(decay_rows)} decay rows; "
            f"stored {snapshot_count} catalog snapshot records"
        )


if __name__ == "__main__":
    main()
