from datetime import date, datetime
from pydantic import BaseModel, ConfigDict


class SatelliteRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    norad_cat_id: int
    international_designator: str | None
    object_name: str | None
    object_type: str | None
    country: str | None
    launch_date: date | None
    launch_site: str | None
    decay_date: date | None
    period_minutes: float | None
    inclination_deg: float | None
    apogee_km: float | None
    perigee_km: float | None
    rcs_value: float | None
    rcs_size: str | None
    current_status: str | None
    fetched_at: datetime


class SatellitePage(BaseModel):
    total: int
    limit: int
    offset: int
    items: list[SatelliteRead]


class DecayEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    norad_cat_id: int
    decay_epoch: datetime
    object_name: str | None
    country: str | None
    source: str | None
    msg_epoch: datetime | None


class DecayEventPage(BaseModel):
    total: int
    limit: int
    offset: int
    items: list[DecayEventRead]


class DecayYearCount(BaseModel):
    year: int
    count: int


class LaunchYearCount(BaseModel):
    year: int
    count: int


class CountrySatelliteCount(BaseModel):
    country: str
    count: int


class CountryDecayCount(BaseModel):
    country: str
    count: int


class SyncFeedStatus(BaseModel):
    feed_name: str
    last_success_at: datetime | None
    watermark: datetime | None
    records_received: int
    last_error: str | None


class HealthResponse(BaseModel):
    status: str
    database: str
