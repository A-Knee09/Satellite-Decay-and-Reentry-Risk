from datetime import date, datetime, timezone
from unittest.mock import Mock

import pytest

from src.schemas import DecayEventRead, SatelliteRead
from src.sync_spacetrack import _date, _datetime, _number, _satellite_values, _decay_values, fetch_decays


def test_satcat_source_row_is_normalized_and_payload_is_preserved():
    source = {
        "NORAD_CAT_ID": "25544",
        "SATNAME": "ISS (ZARYA)",
        "OBJECT_TYPE": "PAY",
        "COUNTRY": "ISS",
        "LAUNCH": "1998-11-20",
        "APOGEE": "420.5",
        "PERIGEE": "417.2",
        "SOURCE_FIELD_NOT_YET_MAPPED": "preserved",
    }

    values = _satellite_values(source)

    assert values is not None
    assert values["norad_cat_id"] == 25544
    assert values["launch_date"] == date(1998, 11, 20)
    assert values["apogee_km"] == 420.5
    assert values["source_payload"]["SOURCE_FIELD_NOT_YET_MAPPED"] == "preserved"
    assert SatelliteRead.model_validate({**values, "fetched_at": datetime.now(timezone.utc)})


def test_decay_source_row_requires_id_and_event_time():
    source = {
        "NORAD_CAT_ID": "43210",
        "DECAY_EPOCH": "2025-01-02T03:04:05Z",
        "OBJECT_NAME": "TEST OBJECT",
        "COUNTRY": "USA",
        "SOURCE": "TIP_msg",
    }

    values = _decay_values(source)

    assert values is not None
    assert values["decay_epoch"] == datetime(2025, 1, 2, 3, 4, 5, tzinfo=timezone.utc)
    assert DecayEventRead.model_validate(values)
    assert _decay_values({"NORAD_CAT_ID": "43210"}) is None
    assert _decay_values({"DECAY_EPOCH": "2025-01-02T03:04:05Z"}) is None


def test_source_value_parsers_handle_missing_and_malformed_values():
    assert _date("") is None
    assert _date("not-a-date") is None
    assert _datetime("not-a-timestamp") is None
    assert _number("NaN") is None
    assert _number("Infinity") is None


@pytest.mark.parametrize(
    ("initial_import", "criteria"),
    [(True, "DECAY_EPOCH/>>1990-01-01"), (False, "MSG_EPOCH/%3Enow-1")],
)
def test_decay_query_distinguishes_initial_import_from_refresh(initial_import, criteria):
    session = Mock()
    session.get.return_value.headers = {"Content-Type": "application/json"}
    session.get.return_value.json.return_value = []

    assert fetch_decays(session, initial_import=initial_import) == []
    session.get.assert_called_once_with(
        f"https://www.space-track.org/basicspacedata/query/class/decay/{criteria}/format/json",
        timeout=(15, 180),
    )
