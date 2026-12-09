# Satellite Catalog and Decay Analysis

The project explores satellites represented in Space-Track's catalog, with decay analysis as one feature alongside temporal and geopolitical analysis. The backend uses `uv`, FastAPI, Pydantic, SQLAlchemy, and PostgreSQL. The React frontend is built with Bun and Vite. The core uses Space-Track records only; it does not seed or serve dummy data.

## Data refresh cadence

Run `uv run python -m src.sync_spacetrack` manually during development. The sync enforces a 24-hour minimum interval separately for both feeds. After a successful full SATCAT fetch, it stores one normalized catalog snapshot no more than once every seven days; the first snapshot can use the most recent successful SATCAT sync without another API request. This begins history from the current catalog and does not recreate past snapshots. Before production, schedule the SATCAT refresh according to Space-Track guidance and review the API's current rate limits. Decay records use Space-Track's message/ingestion epoch with a seven-day overlap, so retries and recent backfills are upserted idempotently.

## Local setup

1. Install `uv` if needed and copy `.env.example` to `.env`; fill in Space-Track credentials. Keep `.env` private.
2. Start PostgreSQL with `docker compose up -d db` (the Compose mapping exposes it on host port `5433`).
3. Install dependencies with `uv sync`.
4. Run `uv run python -m src.sync_spacetrack` when you want to refresh; each feed has a 24-hour minimum interval.
5. Start the API with `uv run uvicorn src.main:app --reload`.
6. In another terminal, run `cd frontend && bun install && bun run dev`. The frontend is served at `http://127.0.0.1:5173` and reads the API at `http://127.0.0.1:8000` by default.

SQLAlchemy creates the tables from `src/models.py` when the API or sync starts. FastAPI's generated documentation is available at `/docs`. `compose.yaml` is for local development; use managed PostgreSQL credentials and backups for a hosted application.

## Database schema

- `satellites`: one row per cataloged NORAD ID, including objects without a decay record. Stores name, international designator, type, country, launch and decay dates, site, orbit measurements, status, and full source JSON.
- `decay_events`: one row per NORAD ID with a decay event. Stores decay timestamp, name, country, source, ingest timestamp, and full source JSON.
- `spacetrack_sync_state`: per-feed last successful sync, ingestion watermark, and record count.
- `satellite_catalog_snapshots`: timestamp and row count for each complete periodic SATCAT observation.
- `satellite_snapshot_records`: typed per-object SATCAT values captured in each snapshot. Historical analysis starts with the first saved snapshot; it does not infer earlier states.

The source JSON columns preserve fields not yet represented as typed columns. Catalog and decay records are separate and share `norad_cat_id` as their key. Decay counts describe objects that left orbit and do not by themselves measure the debris population in orbit.

## API endpoints

- `GET /health`: checks the database connection.
- `GET /api/v1/satellites`: paginated SATCAT records, optionally filtered by name/NORAD ID/designator, country, object type, launch-year range, or decay status; supports sorting by selected catalog columns.
- `GET /api/v1/satellites/filters`: distinct country, object type, and launch year values available for catalog filters.
- `GET /api/v1/satellites/{norad_cat_id}`: one catalog record.
- `GET /api/v1/decays`: paginated events, optionally filtered by date range and country.
- `GET /api/v1/decays/{norad_cat_id}`: one decay event.
- `GET /api/v1/analytics/decays/by-year`: decay counts grouped by year, optionally filtered by country and event-time range.
- `GET /api/v1/analytics/decays/by-month`: monthly decay counts over a selected year range, optionally filtered by country.
- `GET /api/v1/analytics/decays/composition`: decay counts by year, catalog object type, and approximate altitude band; altitude bands are not orbit risk estimates.
- `GET /api/v1/analytics/decays/by-country`: decay counts grouped by country.
- `GET /api/v1/analytics/satellites/by-launch-year`: catalog object counts grouped by launch year, optionally filtered by country. Counts are catalog objects, not unique launches.
- `GET /api/v1/analytics/satellites/by-country`: catalog counts grouped by country.
- `GET /api/v1/analytics/satellites/summary`: filtered catalog totals and decay-date counts.
- `GET /api/v1/analytics/satellites/distribution`: filtered catalog distribution by object type, country, or launch year.
- `GET /api/v1/analytics/satellites/orbit-profile`: sampled catalog records with perigee, apogee, and inclination for an orbital profile plot.
- `GET /api/v1/analytics/satellites/lifetimes`: observed launch-to-decay duration summaries by object class and RCS size category, plus a random orbit sample for relationship plots. Requires valid launch and decay dates; it does not estimate active-object lifetimes.
- `GET /api/v1/analytics/satellites/coverage`: field completeness for the current catalog, latest SATCAT sync time, and recent snapshot counts.
- `GET /api/v1/sync-status`: per-feed sync time and watermark.

## Data models

SQLAlchemy models: `Satellite`, `SatelliteCatalogSnapshot`, `SatelliteSnapshotRecord`, `DecayEvent`, and `SyncState`.

Pydantic response models: `SatelliteRead`, `SatellitePage`, `DecayEventRead`, `DecayEventPage`, `DecayYearCount`, `DecayMonthCount`, `DecayCompositionItem`, `LaunchYearCount`, `CountrySatelliteCount`, `CountryDecayCount`, `LifetimeAnalysis`, `LifetimeByType`, `LifetimeByCategory`, `LifetimeOrbitPoint`, `SatelliteDataCoverage`, `CatalogSnapshotPoint`, `CoverageField`, `SyncFeedStatus`, and `HealthResponse`. FastAPI validates query parameters and serializes database records through these response models.
