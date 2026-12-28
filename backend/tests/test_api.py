from src.main import app, health
from src.models import SyncState
from src.schemas import SyncFeedStatus


class HealthySession:
    def execute(self, statement):
        return statement


class UnavailableSession:
    def execute(self, statement):
        raise ConnectionError("database unavailable")


def test_health_response_reports_database_connection():
    response = health(HealthySession())

    assert response.model_dump() == {"status": "ok", "database": "connected"}


def test_health_returns_service_unavailable_when_database_fails():
    from fastapi import HTTPException
    import pytest

    with pytest.raises(HTTPException) as error:
        health(UnavailableSession())

    assert error.value.status_code == 503
    assert error.value.detail == "Database unavailable"


def test_openapi_describes_catalog_validation_and_response_contract():
    schema = app.openapi()
    catalog = schema["paths"]["/api/v1/satellites"]["get"]
    parameters = {parameter["name"]: parameter for parameter in catalog["parameters"]}

    assert parameters["limit"]["schema"]["minimum"] == 1
    assert parameters["limit"]["schema"]["maximum"] == 500
    assert catalog["responses"]["200"]["content"]["application/json"]["schema"]["$ref"].endswith(
        "/SatellitePage"
    )


def test_public_sync_status_hides_existing_failure_details():
    state = SyncState(feed_name="decay", records_received=0, last_error="Internal SQL details")

    response = SyncFeedStatus.model_validate(state, from_attributes=True)

    assert response.model_dump()["last_error"] == "Data sync failed."
    state.last_error = None
    assert SyncFeedStatus.model_validate(state, from_attributes=True).last_error is None
