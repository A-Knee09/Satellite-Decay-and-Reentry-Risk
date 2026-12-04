"""Daily Space-Track SATCAT and decay ingestion into PostgreSQL."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
import math

import requests
from rich.console import Console
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from src.database import Base, SessionLocal, engine, settings
from src.models import DecayEvent, Satellite, SyncState

API_BASE_URL = "https://www.space-track.org"
OVERLAP_DAYS = 7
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


def fetch_decays(session: requests.Session, watermark: datetime | None) -> list[dict]:
    if watermark:
        since = (watermark - timedelta(days=OVERLAP_DAYS)).astimezone(timezone.utc)
        criteria = f"MSG_EPOCH/>>{since:%Y-%m-%d}"
    else:
        criteria = "DECAY_EPOCH/>>1990-01-01"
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
        session.execute(stmt.on_conflict_do_update(index_elements=["norad_cat_id"], set_=updates))
    return len(values)


def _current_state(session, feed_name: str) -> SyncState | None:
    return session.get(SyncState, feed_name)


def main() -> None:
    Base.metadata.create_all(bind=engine)
    now = datetime.now(timezone.utc)
    with SessionLocal() as session:
        decay_state = _current_state(session, "decay")
        satcat_state = _current_state(session, "satcat")
        decay_due = decay_state is None or decay_state.last_success_at is None or now - decay_state.last_success_at >= timedelta(hours=24)
        satcat_due = (
            (satcat_state is None or satcat_state.last_success_at is None
             or now - satcat_state.last_success_at >= timedelta(hours=24))
        )
        watermark = decay_state.watermark if decay_state else None

    if not decay_due and not satcat_due:
        console.print("Both feeds were synced in the last 24 hours; skipping")
        return

    session_http = _open_session()
    satellite_rows = fetch_satellites(session_http) if satcat_due else []
    decay_rows = fetch_decays(session_http, watermark) if decay_due else []

    with SessionLocal.begin() as session:
        if satcat_due:
            received = _upsert(session, Satellite, satellite_rows, _satellite_values)
            state = _current_state(session, "satcat") or SyncState(feed_name="satcat")
            state.last_success_at = datetime.now(timezone.utc)
            state.records_received = received
            state.last_error = None
            session.add(state)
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

    console.print(f"Synced {len(satellite_rows)} SATCAT rows and {len(decay_rows)} decay rows")


if __name__ == "__main__":
    main()
