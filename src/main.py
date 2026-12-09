from contextlib import asynccontextmanager
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import String, cast, case, func, select
from sqlalchemy.orm import Session

from src.database import Base, engine, get_session, settings
from src.models import DecayEvent, Satellite, SatelliteCatalogSnapshot, SyncState
from src.schemas import (
    CountrySatelliteCount,
    CountryDecayCount,
    DecayEventPage,
    DecayEventRead,
    DecayYearCount,
    DecayMonthCount,
    HealthResponse,
    LaunchYearCount,
    SatellitePage,
    SatelliteRead,
    SatelliteFilterOptions,
    SatelliteDistributionItem,
    SatelliteSummary,
    OrbitProfile,
    OrbitProfilePoint,
    LifetimeAnalysis,
    LifetimeByType,
    LifetimeByCategory,
    LifetimeOrbitPoint,
    DecayCompositionItem,
    CoverageField,
    CatalogSnapshotPoint,
    SatelliteDataCoverage,
    SyncFeedStatus,
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(
    title="Satellite Catalog API",
    description="API for Space-Track catalog records and satellite decay events.",
    version="0.1.0",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in settings.cors_origins.split(",") if origin.strip()],
    allow_credentials=False,
    allow_methods=["GET"],
    allow_headers=["*"],
)


@app.get("/health", response_model=HealthResponse, tags=["system"])
def health(session: Session = Depends(get_session)):
    try:
        session.execute(select(1))
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Database unavailable") from exc
    return HealthResponse(status="ok", database="connected")


def _satellite_filters(
    country: str | None = None,
    object_type: str | None = None,
    launch_year: int | None = None,
    launch_year_start: int | None = None,
    launch_year_end: int | None = None,
    has_decayed: bool | None = None,
    search: str | None = None,
):
    filters = []
    if country:
        filters.append(func.lower(Satellite.country) == country.lower())
    if object_type:
        filters.append(func.lower(Satellite.object_type) == object_type.lower())
    if launch_year is not None:
        filters.extend((Satellite.launch_date >= date(launch_year, 1, 1),
                        Satellite.launch_date < date(launch_year + 1, 1, 1)))
    if launch_year_start is not None and launch_year_end is not None and launch_year_start > launch_year_end:
        raise HTTPException(status_code=422, detail="launch_year_start must not exceed launch_year_end")
    if launch_year_start is not None:
        filters.append(Satellite.launch_date >= date(launch_year_start, 1, 1))
    if launch_year_end is not None:
        filters.append(Satellite.launch_date < date(launch_year_end + 1, 1, 1))
    if has_decayed is True:
        filters.append(Satellite.decay_date.is_not(None))
    elif has_decayed is False:
        filters.append(Satellite.decay_date.is_(None))
    if search:
        term = f"%{search.strip()}%"
        filters.append(
            Satellite.object_name.ilike(term)
            | cast(Satellite.norad_cat_id, String).ilike(term)
            | Satellite.international_designator.ilike(term)
        )
    return filters


@app.get("/api/v1/satellites", response_model=SatellitePage, tags=["satellites"])
def list_satellites(
    country: str | None = None,
    object_type: str | None = None,
    launch_year: int | None = Query(default=None, ge=1957, le=2200),
    launch_year_start: int | None = Query(default=None, ge=1957, le=2200),
    launch_year_end: int | None = Query(default=None, ge=1957, le=2200),
    has_decayed: bool | None = None,
    search: str | None = Query(default=None, min_length=1, max_length=100),
    sort_by: Literal["object_name", "norad_cat_id", "object_type", "country", "launch_date", "perigee_km", "decay_date"] | None = None,
    sort_order: Literal["asc", "desc"] = "asc",
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    session: Session = Depends(get_session),
):
    filters = _satellite_filters(
        country, object_type, launch_year, launch_year_start, launch_year_end, has_decayed, search
    )

    total = session.scalar(select(func.count()).select_from(Satellite).where(*filters)) or 0
    sort_columns = {
        "object_name": Satellite.object_name,
        "norad_cat_id": Satellite.norad_cat_id,
        "object_type": Satellite.object_type,
        "country": Satellite.country,
        "launch_date": Satellite.launch_date,
        "perigee_km": Satellite.perigee_km,
        "decay_date": Satellite.decay_date,
    }
    sort_column = sort_columns.get(sort_by or "norad_cat_id")
    order_expression = sort_column.desc().nullslast() if sort_order == "desc" else sort_column.asc().nullslast()
    items = session.scalars(
        select(Satellite).where(*filters).order_by(order_expression, Satellite.norad_cat_id)
        .limit(limit).offset(offset)
    ).all()
    return SatellitePage(total=total, limit=limit, offset=offset, items=items)


@app.get(
    "/api/v1/satellites/filters",
    response_model=SatelliteFilterOptions,
    tags=["satellites"],
)
def satellite_filter_options(session: Session = Depends(get_session)):
    countries = session.scalars(
        select(Satellite.country)
        .where(Satellite.country.is_not(None))
        .distinct()
        .order_by(Satellite.country)
    ).all()
    object_types = session.scalars(
        select(Satellite.object_type)
        .where(Satellite.object_type.is_not(None))
        .distinct()
        .order_by(Satellite.object_type)
    ).all()
    launch_year_values = session.scalars(
        select(func.extract("year", Satellite.launch_date))
        .where(Satellite.launch_date.is_not(None))
        .distinct()
        .order_by(func.extract("year", Satellite.launch_date).desc())
    ).all()
    return SatelliteFilterOptions(
        countries=list(countries),
        object_types=list(object_types),
        launch_years=[int(year) for year in launch_year_values],
    )


@app.get(
    "/api/v1/analytics/satellites/summary",
    response_model=SatelliteSummary,
    tags=["analytics"],
)
def satellite_summary(
    country: str | None = None,
    object_type: str | None = None,
    launch_year: int | None = Query(default=None, ge=1957, le=2200),
    launch_year_start: int | None = Query(default=None, ge=1957, le=2200),
    launch_year_end: int | None = Query(default=None, ge=1957, le=2200),
    has_decayed: bool | None = None,
    search: str | None = Query(default=None, min_length=1, max_length=100),
    session: Session = Depends(get_session),
):
    filters = _satellite_filters(
        country, object_type, launch_year, launch_year_start, launch_year_end, has_decayed, search
    )
    row = session.execute(
        select(
            func.count().label("total"),
            func.count(Satellite.decay_date).label("with_decay_date"),
            func.count().filter(Satellite.decay_date.is_(None)).label("without_decay_date"),
        ).where(*filters)
    ).one()
    return SatelliteSummary(
        total=row.total,
        with_decay_date=row.with_decay_date,
        without_decay_date=row.without_decay_date,
    )


@app.get(
    "/api/v1/analytics/satellites/lifetimes",
    response_model=LifetimeAnalysis,
    tags=["analytics"],
)
def satellite_lifetime_analysis(
    country: str | None = None,
    object_type: str | None = None,
    launch_year_start: int | None = Query(default=None, ge=1957, le=2200),
    launch_year_end: int | None = Query(default=None, ge=1957, le=2200),
    session: Session = Depends(get_session),
):
    """Describe recorded launch-to-decay durations and their association with catalog orbit values."""
    filters = _satellite_filters(
        country=country,
        object_type=object_type,
        launch_year_start=launch_year_start,
        launch_year_end=launch_year_end,
    )
    if launch_year_start is not None and launch_year_end is not None and launch_year_start > launch_year_end:
        raise HTTPException(status_code=422, detail="launch_year_start must not exceed launch_year_end")
    filters.extend((
        Satellite.launch_date.is_not(None),
        Satellite.decay_date.is_not(None),
        Satellite.decay_date >= Satellite.launch_date,
    ))
    lifetime_days = (Satellite.decay_date - Satellite.launch_date).label("lifetime_days")
    measured = session.scalar(
        select(func.count()).select_from(Satellite).where(*filters)
    ) or 0
    median = session.scalar(
        select(func.percentile_cont(0.5).within_group(lifetime_days)).select_from(Satellite).where(*filters)
    )
    group_type = func.coalesce(Satellite.object_type, "Unknown").label("object_type")
    grouped = session.execute(
        select(
            group_type,
            func.count().label("objects"),
            func.percentile_cont(0.5).within_group(lifetime_days).label("median_days"),
            func.avg(lifetime_days).label("mean_days"),
        )
        .where(*filters)
        .group_by(group_type)
        .order_by(func.count().desc(), group_type)
    ).all()
    rcs_size = func.coalesce(Satellite.rcs_size, "Unknown").label("category")
    size_rows = session.execute(
        select(
            rcs_size,
            func.count().label("objects"),
            func.percentile_cont(0.5).within_group(lifetime_days).label("median_days"),
            func.avg(lifetime_days).label("mean_days"),
        )
        .where(*filters)
        .group_by(rcs_size)
        .order_by(func.count().desc(), rcs_size)
    ).all()

    orbit_filters = [*filters,
        Satellite.perigee_km.is_not(None),
        Satellite.apogee_km.is_not(None),
        Satellite.inclination_deg.is_not(None),
    ]
    orbit_rows = session.execute(
        select(
            Satellite.norad_cat_id,
            Satellite.object_name,
            Satellite.object_type,
            lifetime_days,
            Satellite.perigee_km,
            Satellite.apogee_km,
            Satellite.inclination_deg,
        )
        .where(*orbit_filters)
        .order_by(func.random())
        .limit(500)
    ).all()
    return LifetimeAnalysis(
        measured_objects=measured,
        median_lifetime_days=float(median) if median is not None else None,
        by_object_type=[
            LifetimeByType(
                object_type=row.object_type,
                objects=row.objects,
                median_days=float(row.median_days),
                mean_days=float(row.mean_days),
            )
            for row in grouped
        ],
        by_rcs_size=[
            LifetimeByCategory(
                category=row.category,
                objects=row.objects,
                median_days=float(row.median_days),
                mean_days=float(row.mean_days),
            )
            for row in size_rows
        ],
        orbit_sample=[
            LifetimeOrbitPoint(
                norad_cat_id=row.norad_cat_id,
                object_name=row.object_name,
                object_type=row.object_type,
                lifetime_days=row.lifetime_days,
                perigee_km=row.perigee_km,
                apogee_km=row.apogee_km,
                inclination_deg=row.inclination_deg,
            )
            for row in orbit_rows
        ],
    )


@app.get(
    "/api/v1/analytics/satellites/distribution",
    response_model=list[SatelliteDistributionItem],
    tags=["analytics"],
)
def satellite_distribution(
    dimension: Literal["object_type", "country", "launch_year"],
    country: str | None = None,
    object_type: str | None = None,
    launch_year: int | None = Query(default=None, ge=1957, le=2200),
    launch_year_start: int | None = Query(default=None, ge=1957, le=2200),
    launch_year_end: int | None = Query(default=None, ge=1957, le=2200),
    has_decayed: bool | None = None,
    search: str | None = Query(default=None, min_length=1, max_length=100),
    limit: int = Query(default=12, ge=1, le=100),
    session: Session = Depends(get_session),
):
    filters = _satellite_filters(
        country, object_type, launch_year, launch_year_start, launch_year_end, has_decayed, search
    )
    if dimension == "object_type":
        category = func.coalesce(Satellite.object_type, "Unknown").label("category")
        ordering = func.count().desc()
    elif dimension == "country":
        category = func.coalesce(Satellite.country, "Unknown").label("category")
        ordering = func.count().desc()
    else:
        category = func.extract("year", Satellite.launch_date).label("category")
        filters.append(Satellite.launch_date.is_not(None))
        ordering = category
    rows = session.execute(
        select(category, func.count().label("count"))
        .where(*filters)
        .group_by(category)
        .order_by(category.desc() if dimension == "launch_year" else ordering)
        .limit(limit)
    ).all()
    if dimension == "launch_year":
        rows = sorted(rows, key=lambda row: row.category)
    return [
        SatelliteDistributionItem(
            category=str(int(row.category)) if dimension == "launch_year" else row.category,
            count=row.count,
        )
        for row in rows
    ]


@app.get(
    "/api/v1/analytics/satellites/orbit-profile",
    response_model=OrbitProfile,
    tags=["analytics"],
)
def satellite_orbit_profile(
    country: str | None = None,
    object_type: str | None = None,
    launch_year: int | None = Query(default=None, ge=1957, le=2200),
    launch_year_start: int | None = Query(default=None, ge=1957, le=2200),
    launch_year_end: int | None = Query(default=None, ge=1957, le=2200),
    has_decayed: bool | None = None,
    search: str | None = Query(default=None, min_length=1, max_length=100),
    limit: int = Query(default=1200, ge=100, le=3000),
    session: Session = Depends(get_session),
):
    filters = _satellite_filters(
        country, object_type, launch_year, launch_year_start, launch_year_end, has_decayed, search
    )
    complete_orbit = (
        Satellite.perigee_km.is_not(None),
        Satellite.apogee_km.is_not(None),
        Satellite.inclination_deg.is_not(None),
    )
    query = select(Satellite).where(*filters, *complete_orbit)
    total = session.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = session.scalars(query.order_by(func.random()).limit(limit)).all()
    points = [
        OrbitProfilePoint(
            norad_cat_id=row.norad_cat_id,
            object_name=row.object_name,
            object_type=row.object_type,
            country=row.country,
            perigee_km=row.perigee_km,
            apogee_km=row.apogee_km,
            inclination_deg=row.inclination_deg,
        )
        for row in rows
    ]
    return OrbitProfile(total_available=total, sampled=len(points), items=points)


@app.get("/api/v1/satellites/{norad_cat_id}", response_model=SatelliteRead, tags=["satellites"])
def get_satellite(norad_cat_id: int, session: Session = Depends(get_session)):
    satellite = session.get(Satellite, norad_cat_id)
    if satellite is None:
        raise HTTPException(status_code=404, detail="Satellite not found in catalog")
    return satellite


@app.get("/api/v1/decays", response_model=DecayEventPage, tags=["decays"])
def list_decays(
    start: datetime | None = None,
    end: datetime | None = None,
    country: str | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    session: Session = Depends(get_session),
):
    filters = []
    if start:
        filters.append(DecayEvent.decay_epoch >= start)
    if end:
        filters.append(DecayEvent.decay_epoch < end)
    if country:
        filters.append(func.lower(DecayEvent.country) == country.lower())
    total = session.scalar(select(func.count()).select_from(DecayEvent).where(*filters)) or 0
    items = session.scalars(
        select(DecayEvent).where(*filters).order_by(DecayEvent.decay_epoch.desc())
        .limit(limit).offset(offset)
    ).all()
    return DecayEventPage(total=total, limit=limit, offset=offset, items=items)


@app.get("/api/v1/decays/{norad_cat_id}", response_model=DecayEventRead, tags=["decays"])
def get_decay(norad_cat_id: int, session: Session = Depends(get_session)):
    event = session.get(DecayEvent, norad_cat_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Decay event not found")
    return event


@app.get("/api/v1/analytics/decays/by-year", response_model=list[DecayYearCount], tags=["analytics"])
def decays_by_year(
    start_year: int = Query(default=1999, ge=1900, le=2200),
    end_year: int = Query(default=2100, ge=1900, le=2200),
    country: str | None = None,
    start: datetime | None = None,
    end: datetime | None = None,
    session: Session = Depends(get_session),
):
    if start_year > end_year:
        raise HTTPException(status_code=422, detail="start_year must not exceed end_year")
    if start and end and start > end:
        raise HTTPException(status_code=422, detail="start must not be after end")
    year_col = func.extract("year", DecayEvent.decay_epoch).label("year")
    filters = [
        DecayEvent.decay_epoch >= datetime(start_year, 1, 1, tzinfo=timezone.utc),
        DecayEvent.decay_epoch < datetime(end_year + 1, 1, 1, tzinfo=timezone.utc),
    ]
    if start:
        filters.append(DecayEvent.decay_epoch >= start)
    if end:
        filters.append(DecayEvent.decay_epoch < end)
    if country:
        filters.append(func.lower(DecayEvent.country) == country.lower())
    rows = session.execute(
        select(year_col, func.count().label("count"))
        .where(*filters)
        .group_by(year_col).order_by(year_col)
    ).all()
    return [DecayYearCount(year=int(year), count=count) for year, count in rows]


@app.get(
    "/api/v1/analytics/decays/by-month",
    response_model=list[DecayMonthCount],
    tags=["analytics"],
)
def decays_by_month(
    start_year: int = Query(default=1999, ge=1900, le=2200),
    end_year: int = Query(default=2100, ge=1900, le=2200),
    country: str | None = None,
    session: Session = Depends(get_session),
):
    if start_year > end_year:
        raise HTTPException(status_code=422, detail="start_year must not exceed end_year")
    month_col = func.extract("month", DecayEvent.decay_epoch).label("month")
    filters = [
        DecayEvent.decay_epoch >= datetime(start_year, 1, 1, tzinfo=timezone.utc),
        DecayEvent.decay_epoch < datetime(end_year + 1, 1, 1, tzinfo=timezone.utc),
    ]
    if country:
        filters.append(func.lower(DecayEvent.country) == country.lower())
    rows = session.execute(
        select(month_col, func.count().label("count"))
        .where(*filters)
        .group_by(month_col)
        .order_by(month_col)
    ).all()
    return [DecayMonthCount(month=int(month), count=count) for month, count in rows]


@app.get(
    "/api/v1/analytics/decays/composition",
    response_model=list[DecayCompositionItem],
    tags=["analytics"],
)
def decays_by_composition(
    start_year: int = Query(default=1999, ge=1900, le=2200),
    end_year: int = Query(default=2100, ge=1900, le=2200),
    country: str | None = None,
    session: Session = Depends(get_session),
):
    if start_year > end_year:
        raise HTTPException(status_code=422, detail="start_year must not exceed end_year")
    year_col = func.extract("year", DecayEvent.decay_epoch).label("year")
    mean_altitude = (Satellite.apogee_km + Satellite.perigee_km) / 2
    altitude_band = case(
        (Satellite.apogee_km.is_(None) | Satellite.perigee_km.is_(None), "Unknown orbit"),
        (mean_altitude < 2000, "Below 2,000 km"),
        (mean_altitude < 35786, "2,000–35,786 km"),
        (mean_altitude <= 36000, "Near GEO altitude"),
        else_="Above 36,000 km",
    ).label("altitude_band")
    object_type = func.coalesce(Satellite.object_type, "Unknown").label("object_type")
    filters = [
        DecayEvent.decay_epoch >= datetime(start_year, 1, 1, tzinfo=timezone.utc),
        DecayEvent.decay_epoch < datetime(end_year + 1, 1, 1, tzinfo=timezone.utc),
    ]
    if country:
        filters.append(func.lower(DecayEvent.country) == country.lower())
    rows = session.execute(
        select(year_col, object_type, altitude_band, func.count().label("count"))
        .select_from(DecayEvent)
        .outerjoin(Satellite, Satellite.norad_cat_id == DecayEvent.norad_cat_id)
        .where(*filters)
        .group_by(year_col, object_type, altitude_band)
        .order_by(year_col, object_type, altitude_band)
    ).all()
    return [
        DecayCompositionItem(year=int(row.year), object_type=row.object_type,
                             altitude_band=row.altitude_band, count=row.count)
        for row in rows
    ]


@app.get("/api/v1/analytics/decays/by-country", response_model=list[CountryDecayCount], tags=["analytics"])
def decays_by_country(
    limit: int = Query(default=50, ge=1, le=250), session: Session = Depends(get_session)
):
    rows = session.execute(
        select(DecayEvent.country, func.count().label("count"))
        .where(DecayEvent.country.is_not(None))
        .group_by(DecayEvent.country).order_by(func.count().desc()).limit(limit)
    ).all()
    return [CountryDecayCount(country=country, count=count) for country, count in rows]


@app.get("/api/v1/analytics/satellites/by-launch-year", response_model=list[LaunchYearCount], tags=["analytics"])
def satellites_by_launch_year(
    start_year: int = Query(default=1957, ge=1900, le=2200),
    end_year: int = Query(default=2100, ge=1900, le=2200),
    country: str | None = None,
    session: Session = Depends(get_session),
):
    if start_year > end_year:
        raise HTTPException(status_code=422, detail="start_year must not exceed end_year")
    year_col = func.extract("year", Satellite.launch_date).label("year")
    filters = [
        Satellite.launch_date >= date(start_year, 1, 1),
        Satellite.launch_date < date(end_year + 1, 1, 1),
    ]
    if country:
        filters.append(func.lower(Satellite.country) == country.lower())
    rows = session.execute(
        select(year_col, func.count().label("count"))
        .where(*filters)
        .group_by(year_col).order_by(year_col)
    ).all()
    return [LaunchYearCount(year=int(year), count=count) for year, count in rows]


@app.get("/api/v1/analytics/satellites/by-country", response_model=list[CountrySatelliteCount], tags=["analytics"])
def satellites_by_country(
    limit: int = Query(default=50, ge=1, le=250), session: Session = Depends(get_session)
):
    rows = session.execute(
        select(Satellite.country, func.count().label("count"))
        .where(Satellite.country.is_not(None))
        .group_by(Satellite.country).order_by(func.count().desc()).limit(limit)
    ).all()
    return [CountrySatelliteCount(country=country, count=count) for country, count in rows]


@app.get("/api/v1/sync-status", response_model=list[SyncFeedStatus], tags=["system"])
def sync_status(session: Session = Depends(get_session)):
    return session.scalars(select(SyncState).order_by(SyncState.feed_name)).all()


@app.get(
    "/api/v1/analytics/satellites/coverage",
    response_model=SatelliteDataCoverage,
    tags=["analytics"],
)
def satellite_data_coverage(session: Session = Depends(get_session)):
    columns = [
        ("Object class", Satellite.object_type),
        ("Country attribution", Satellite.country),
        ("Launch date", Satellite.launch_date),
        ("Decay date", Satellite.decay_date),
        ("Launch site", Satellite.launch_site),
        ("Orbital period", Satellite.period_minutes),
        ("Inclination", Satellite.inclination_deg),
        ("Apogee", Satellite.apogee_km),
        ("Perigee", Satellite.perigee_km),
        ("RCS size class", Satellite.rcs_size),
    ]
    selected = [func.count().label("total")]
    selected.extend(func.count(column).label(f"field_{index}") for index, (_, column) in enumerate(columns))
    row = session.execute(select(*selected).select_from(Satellite)).one()
    fields = [
        CoverageField(name=name, available=getattr(row, f"field_{index}"), total=row.total)
        for index, (name, _) in enumerate(columns)
    ]
    latest_sync = session.get(SyncState, "satcat")
    snapshots = session.scalars(
        select(SatelliteCatalogSnapshot)
        .order_by(SatelliteCatalogSnapshot.captured_at.desc())
        .limit(104)
    ).all()
    return SatelliteDataCoverage(
        fields=fields,
        latest_catalog_sync=latest_sync.last_success_at if latest_sync else None,
        snapshots=[
            CatalogSnapshotPoint(
                captured_at=snapshot.captured_at,
                record_count=snapshot.record_count,
                source=snapshot.source,
            )
            for snapshot in reversed(snapshots)
        ],
    )
