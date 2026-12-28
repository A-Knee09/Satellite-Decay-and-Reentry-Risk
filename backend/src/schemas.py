from datetime import date, datetime
from pydantic import BaseModel, ConfigDict, field_validator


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


class DecayMonthCount(BaseModel):
    month: int
    count: int


class LaunchYearCount(BaseModel):
    year: int
    count: int


class SatelliteSummary(BaseModel):
    total: int
    with_decay_date: int
    without_decay_date: int


class SatelliteFilterOptions(BaseModel):
    countries: list[str]
    object_types: list[str]
    launch_years: list[int]


class SatelliteDistributionItem(BaseModel):
    category: str
    count: int


class OrbitProfilePoint(BaseModel):
    norad_cat_id: int
    object_name: str | None
    object_type: str | None
    country: str | None
    perigee_km: float
    apogee_km: float
    inclination_deg: float


class OrbitProfile(BaseModel):
    total_available: int
    sampled: int
    items: list[OrbitProfilePoint]


class LifetimeByType(BaseModel):
    object_type: str
    objects: int
    median_days: float
    mean_days: float


class LifetimeByCategory(BaseModel):
    category: str
    objects: int
    median_days: float
    mean_days: float


class LifetimeOrbitPoint(BaseModel):
    norad_cat_id: int
    object_name: str | None
    object_type: str | None
    lifetime_days: int
    perigee_km: float
    apogee_km: float
    inclination_deg: float


class LifetimeAnalysis(BaseModel):
    measured_objects: int
    median_lifetime_days: float | None
    by_object_type: list[LifetimeByType]
    by_rcs_size: list[LifetimeByCategory]
    orbit_sample: list[LifetimeOrbitPoint]


class DecayCompositionItem(BaseModel):
    year: int
    object_type: str
    altitude_band: str
    count: int


class CoverageField(BaseModel):
    name: str
    available: int
    total: int


class CatalogSnapshotPoint(BaseModel):
    captured_at: datetime
    record_count: int
    source: str


class SatelliteDataCoverage(BaseModel):
    fields: list[CoverageField]
    latest_catalog_sync: datetime | None
    snapshots: list[CatalogSnapshotPoint]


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

    @field_validator("last_error")
    @classmethod
    def redact_error_details(cls, value: str | None) -> str | None:
        return "Data sync failed." if value else None


class HealthResponse(BaseModel):
    status: str
    database: str
