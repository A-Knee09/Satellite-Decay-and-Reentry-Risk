# Specula Orbis

Specula Orbis is an observatory for understanding the human-made objects in Earth orbit. It brings satellite catalog records and recorded reentry events into one place, then makes them explorable through a catalog, reentry views, and analysis pages.

The project is intended to cover satellites and other cataloged orbital objects broadly. Reentry and decay analysis is one part of that wider picture. The current analyses describe patterns present in the available records; they are not collision warnings, orbit predictions, or forecasts of when an object will reenter.

All core records come from Space-Track. The application does not generate sample records or fill gaps with fabricated values. If the source does not provide a field, the database and API preserve it as unknown (`null`). Some analysis requires complete fields and therefore uses only the subset of records that has them.

## What the site shows

- **Field guide** introduces the project and the orbital context.
- **Catalog** lets visitors search and filter SATCAT objects, compare catalog fields, and explore object, country, launch-year, and orbit distributions.
- **Reentries** presents recorded decay events and their time and country patterns.
- **Analysis** combines catalog and decay records to explore topics such as orbital profiles, data coverage, object composition, and recorded launch-to-decay durations.

SATCAT is Space-Track's satellite catalog. Its entries include payloads, rocket bodies, and debris, not only functioning satellites. A catalog row is an object record; a decay event is a record that an object left orbit. These are related datasets, but their counts answer different questions.

## Technology and responsibilities

| Part | Technology | Role |
| --- | --- | --- |
| Data collection | Space-Track REST API, Python `requests` | Retrieves SATCAT and decay-feed records using the configured Space-Track account. |
| Backend API | FastAPI | Serves catalog, reentry, analysis, health, and sync-status responses over HTTP. It also publishes interactive API documentation. |
| Data validation | Pydantic | Defines the shape and types of API inputs and outputs, and serializes database records into predictable JSON. |
| Database access | SQLAlchemy ORM with Psycopg | Maps Python database models to PostgreSQL tables and handles database connections and queries. |
| Database | PostgreSQL | Stores the current catalog, recorded decay events, sync state, and periodic catalog observations. |
| Frontend | React, TypeScript, Vite, Bun | Renders the site and requests data from the backend API. Bun manages frontend dependencies and development scripts. |
| Python environment | `uv` | Installs and locks the backend's Python dependencies and runs the API and data sync command. |

The browser talks to FastAPI; it does not connect directly to PostgreSQL or Space-Track. Space-Track credentials stay on the backend, where the sync process uses them to fetch source data. The API reads the resulting local database and returns only the fields needed by the site.

## Data flow

1. The sync command signs in to Space-Track using credentials supplied through environment variables and requests the SATCAT catalog and decay feed.
2. It converts source fields into database-ready values, keeps the original source record as JSONB for traceability, and upserts records by NORAD catalog ID.
3. PostgreSQL holds the normalized fields used for filtering and analysis. Periodic catalog snapshots preserve observations over time; they begin when snapshot collection starts and do not reconstruct historical catalog states.
4. FastAPI queries PostgreSQL through SQLAlchemy and validates each response against a Pydantic response model.
5. The React frontend calls the API with ordinary HTTP `GET` requests, then uses the JSON responses to render tables, filters, summaries, and visualizations.

After the initial decay import, each refresh requests messages from the past day. Writes are upserts keyed by NORAD ID, and an older decay message cannot replace a stored newer message. Sync metadata records the last successful feed run, its watermark, the number of records received, and the failure type. The public API returns a generic failure message, and detailed errors are available in the sync process logs. The standalone polling worker holds a PostgreSQL advisory lock while syncing, preventing multiple worker replicas from polling concurrently.

## PostgreSQL connection and stored data

SQLAlchemy creates a PostgreSQL engine from `DATABASE_URL` using the Psycopg 3 driver. The default local configuration is:

```text
postgresql+psycopg://decay_app:change-me@localhost:5433/satellite_decay
```

The `5433` port is the host port published by the local Compose configuration; PostgreSQL itself listens on `5432` inside its container. `backend/src/database.py` loads settings from the environment (and `backend/.env` for local development), constructs the engine, and provides a SQLAlchemy session to each API request. The API and sync command use the same database setting, so both see the same stored records when configured with the same `.env`.

The main PostgreSQL tables are:

| Table | Contents |
| --- | --- |
| `satellites` | Latest known SATCAT record per NORAD catalog ID, including typed catalog fields and the original source payload. Includes catalog objects with and without a decay date. |
| `decay_events` | Latest stored decay-feed record per NORAD catalog ID, with event time, source, message time, and original payload. |
| `satellite_catalog_snapshots` | A manifest for each periodic full-catalog observation: capture time, record count, and source. |
| `satellite_snapshot_records` | Typed catalog values for each object observed in a snapshot, used for comparisons across collected snapshots. |
| `spacetrack_sync_state` | Per-feed sync time, ingestion watermark, received-record count, and last error. |

The JSONB source payloads retain fields from Space-Track that are not currently exposed as individual columns. Snapshot history is prospective: older states are not inferred from the current catalog.

## Pydantic data models

Pydantic models form the API's public data contract. They keep responses consistent even when the database schema contains extra internal or source-specific fields. The read models use `from_attributes=True` where FastAPI should serialize SQLAlchemy ORM objects directly.

### Catalog and reentry responses

- `SatelliteRead` describes one catalog object: NORAD ID, name, object type, country, launch and decay dates, orbit measurements, radar cross-section category, status, and fetch time.
- `SatellitePage` wraps catalog results with `total`, `limit`, `offset`, and `items` for pagination.
- `SatelliteFilterOptions` supplies the distinct countries, object types, and launch years available to catalog filters.
- `DecayEventRead` describes a recorded event, including its event timestamp, object name, country, source, and message timestamp.
- `DecayEventPage` wraps reentry results with pagination metadata.

### Analysis responses

- `SatelliteSummary` gives filtered catalog totals and the counts with or without a decay date.
- `SatelliteDistributionItem`, `LaunchYearCount`, `CountrySatelliteCount`, and `CountryDecayCount` represent grouped distributions.
- `OrbitProfile` and `OrbitProfilePoint` provide sampled perigee, apogee, and inclination values for the orbit visualization.
- `LifetimeAnalysis`, `LifetimeByType`, `LifetimeByCategory`, and `LifetimeOrbitPoint` describe recorded launch-to-decay durations among objects with the required dates, grouped by object type or radar cross-section size and paired with a sampled orbit subset.
- `DecayYearCount`, `DecayMonthCount`, and `DecayCompositionItem` represent temporal and categorical summaries of recorded decay events.
- `SatelliteDataCoverage`, `CoverageField`, and `CatalogSnapshotPoint` report field completeness and the catalog snapshots available to the application.

### Operational responses

- `SyncFeedStatus` exposes last-success time, watermark, received-record count, and last error for a feed.
- `HealthResponse` reports API health and whether PostgreSQL is reachable.

These are response shapes, not fabricated or separately seeded datasets. Analysis responses are calculated from rows in PostgreSQL, and fields that lack source values remain absent or are excluded from calculations that require them.

## API and frontend relationship

FastAPI exposes versioned read endpoints under `/api/v1`. The frontend's shared API client reads the base URL from `VITE_API_BASE_URL`, sends `GET` requests, handles HTTP errors, and parses JSON into the TypeScript types used by page components. For local development, the default API base is `http://127.0.0.1:8000/api/v1`; the Vite development server runs on port `5173`. CORS allows the configured frontend origins to call the API.

The current endpoint groups are:

| Group | Endpoints | Used for |
| --- | --- | --- |
| System | `GET /health`, `GET /api/v1/sync-status` | Database health and Space-Track feed freshness/status. |
| Catalog | `GET /api/v1/satellites`, `GET /api/v1/satellites/filters`, `GET /api/v1/satellites/{norad_cat_id}` | Catalog search, filters, pagination, sorting, and individual records. |
| Reentries | `GET /api/v1/decays`, `GET /api/v1/decays/{norad_cat_id}` | Recorded decay event listings and individual event details. |
| Decay analysis | `GET /api/v1/analytics/decays/by-year`, `/by-month`, `/composition`, `/by-country` | Temporal, object-type/altitude-band, and country summaries of decay records. |
| Catalog analysis | `GET /api/v1/analytics/satellites/summary`, `/distribution`, `/by-launch-year`, `/by-country`, `/orbit-profile`, `/lifetimes`, `/coverage` | Filtered catalog summaries, distributions, orbital profiles, observed duration analysis, and data coverage. |

FastAPI generates interactive API documentation at `http://127.0.0.1:8000/docs` when the local API is running. The API is read-only for the web application; ingestion is a separate backend command.

## Local development

- [`frontend/`](frontend/) contains the React app, static assets, and Bun configuration.
- [`backend/`](backend/) contains the FastAPI app, Space-Track sync, database migrations, tests, notebooks, and local PostgreSQL configuration.

### Requirements

- Python 3.12 or newer and `uv`
- Bun
- Docker with the Compose plugin, for the local PostgreSQL service
- Space-Track credentials for importing source data

### Start the database, API, and frontend

Run steps 1–6 from `backend/`.

1. Copy `.env.example` to `.env` if you don't already have it, then set the Space-Track credentials. Keep `.env` private; it contains secrets.
2. Start PostgreSQL:

   ```bash
   docker compose up -d db
   ```

3. Install backend and test dependencies:

   ```bash
   uv sync
   ```

4. Apply database migrations:

   ```bash
   uv run alembic upgrade head
   ```

   The initial migration adopts the current schema and safely skips tables that already exist. New schema changes should be added as versioned Alembic migrations.

5. Import or refresh data when desired:

   ```bash
   uv run python -m src.sync_spacetrack
   ```

   Manual development syncs have no cooldown by default (`SPACETRACK_MIN_SYNC_INTERVAL_HOURS=0`). SATCAT snapshots are recorded no more often than once every seven days. Routine decay refreshes cover the previous day, so a missed run can leave a gap.

6. Start the API:

   ```bash
   uv run uvicorn src.main:app --reload
   ```

7. In another terminal at the repository root, install and start the frontend:

   ```bash
   cd frontend
   bun install
   bun run dev
   ```

The frontend is available at `http://127.0.0.1:5173`, the API at `http://127.0.0.1:8000`, and interactive API documentation at `http://127.0.0.1:8000/docs`.

### Automated tests

From the repository root, run the backend test suite with:

```bash
cd backend
uv run pytest
```

The tests check API response and validation contracts, database health handling, Space-Track field conversion, and Pydantic response validation. They use isolated test values and do not seed the application's database.

### Reference notebooks

[Analysis](backend/notebook/Analysis.ipynb) and [EDA](backend/notebook/EDA.ipynb) are tracked for reference. You can save editable copies alongside them as `*.local.ipynb` to keep your changes out of Git. To rerun them, use a separate Jupyter environment with pandas, seaborn, and matplotlib and supply the input CSVs at the paths the notebooks expect.

## Scope and current limitations

- The site describes the records currently collected from Space-Track. It does not imply that every field is present for every object.
- Catalog snapshots can support change-over-time comparisons only from the first snapshot collected onward.
- A launch-to-decay duration is calculated only when both dates exist and the decay date is not earlier than launch. It describes recorded reentries, not the lifetime of active satellites.
- Decay-event counts describe recorded objects that left orbit; they do not measure the current amount of debris in orbit.
- Country fields are source classifications and do not by themselves establish ownership, control, or geopolitical responsibility.

## Hosting

Set the service root for the API and ingestion job to `backend`. Set the static site root to `frontend` and its publish directory to `dist` relative to that root. Configure managed secrets, persistent storage and backups, TLS termination, and monitoring with your hosting provider.
