from contextlib import asynccontextmanager
from datetime import date, datetime, timezone

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from src.database import Base, engine, get_session, settings
from src.models import DecayEvent, Satellite, SyncState
from src.schemas import (
    CountrySatelliteCount,
    CountryDecayCount,
    DecayEventPage,
    DecayEventRead,
    DecayYearCount,
    HealthResponse,
    LaunchYearCount,
    SatellitePage,
    SatelliteRead,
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


@app.get("/api/v1/satellites", response_model=SatellitePage, tags=["satellites"])
def list_satellites(
    country: str | None = None,
    object_type: str | None = None,
    launch_year: int | None = Query(default=None, ge=1957, le=2200),
    has_decayed: bool | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    session: Session = Depends(get_session),
):
    filters = []
    if country:
        filters.append(func.lower(Satellite.country) == country.lower())
    if object_type:
        filters.append(func.lower(Satellite.object_type) == object_type.lower())
    if launch_year is not None:
        filters.extend((Satellite.launch_date >= date(launch_year, 1, 1),
                        Satellite.launch_date < date(launch_year + 1, 1, 1)))
    if has_decayed is True:
        filters.append(Satellite.decay_date.is_not(None))
    elif has_decayed is False:
        filters.append(Satellite.decay_date.is_(None))

    total = session.scalar(select(func.count()).select_from(Satellite).where(*filters)) or 0
    items = session.scalars(
        select(Satellite).where(*filters).order_by(Satellite.norad_cat_id)
        .limit(limit).offset(offset)
    ).all()
    return SatellitePage(total=total, limit=limit, offset=offset, items=items)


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
    session: Session = Depends(get_session),
):
    if start_year > end_year:
        raise HTTPException(status_code=422, detail="start_year must not exceed end_year")
    year_col = func.extract("year", DecayEvent.decay_epoch).label("year")
    rows = session.execute(
        select(year_col, func.count().label("count"))
        .where(DecayEvent.decay_epoch >= datetime(start_year, 1, 1, tzinfo=timezone.utc),
               DecayEvent.decay_epoch < datetime(end_year + 1, 1, 1, tzinfo=timezone.utc))
        .group_by(year_col).order_by(year_col)
    ).all()
    return [DecayYearCount(year=int(year), count=count) for year, count in rows]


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
    session: Session = Depends(get_session),
):
    if start_year > end_year:
        raise HTTPException(status_code=422, detail="start_year must not exceed end_year")
    year_col = func.extract("year", Satellite.launch_date).label("year")
    rows = session.execute(
        select(year_col, func.count().label("count"))
        .where(Satellite.launch_date >= date(start_year, 1, 1),
               Satellite.launch_date < date(end_year + 1, 1, 1))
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
