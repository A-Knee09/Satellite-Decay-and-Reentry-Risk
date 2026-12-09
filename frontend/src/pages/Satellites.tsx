import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { apiGet, formatDate, formatNumber, type Page, type Satellite } from "../api";

type Tab = "objects" | "orbit" | "analysis";
type Filters = { search: string; country: string; object_type: string; launch_year_start: string; launch_year_end: string; has_decayed: string };
type Summary = { total: number; with_decay_date: number; without_decay_date: number };
type Distribution = { category: string; count: number };
type SortField = "object_name" | "object_type" | "country" | "launch_date" | "perigee_km" | "decay_date";
type FilterOptions = { countries: string[]; object_types: string[]; launch_years: number[] };
type OrbitPoint = {
  norad_cat_id: number;
  object_name: string | null;
  object_type: string | null;
  country: string | null;
  perigee_km: number;
  apogee_km: number;
  inclination_deg: number;
};
type OrbitProfile = { total_available: number; sampled: number; items: OrbitPoint[] };

const PAGE_SIZE = 10;
const EMPTY_FILTERS: Filters = { search: "", country: "", object_type: "", launch_year_start: "", launch_year_end: "", has_decayed: "" };

function objectTypeTone(objectType: string | null) {
  const type = (objectType ?? "").toUpperCase();
  if (type.includes("PAYLOAD")) return "payload";
  if (type.includes("ROCKET")) return "rocket";
  if (type.includes("DEBRIS")) return "debris";
  return "other";
}

function toParams(filters: Filters) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  return params;
}

function readError(cause: unknown) {
  return cause instanceof Error ? cause.message : "The API request failed.";
}

export default function Satellites() {
  const [tab, setTab] = useState<Tab>("objects");
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [offset, setOffset] = useState(0);
  const [sortBy, setSortBy] = useState<SortField | null>(null);
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [rows, setRows] = useState<Page<Satellite> | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [profile, setProfile] = useState<OrbitProfile | null>(null);
  const [distributions, setDistributions] = useState<Record<string, Distribution[]>>({});
  const [filterOptions, setFilterOptions] = useState<FilterOptions | null>(null);
  const [filterOptionsError, setFilterOptionsError] = useState("");
  const [loading, setLoading] = useState(true);
  const [viewLoading, setViewLoading] = useState(false);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const filterQuery = useMemo(() => toParams(filters).toString(), [filters]);

  const loadObjects = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const params = toParams(filters);
      params.set("limit", String(PAGE_SIZE));
      params.set("offset", String(offset));
      if (sortBy) {
        params.set("sort_by", sortBy);
        params.set("sort_order", sortOrder);
      }
      const [page, totals] = await Promise.all([
        apiGet<Page<Satellite>>(`/satellites?${params}`, signal),
        apiGet<Summary>(`/analytics/satellites/summary?${filterQuery}`, signal),
      ]);
      setRows(page);
      setSummary(totals);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setError(readError(cause));
    } finally {
      setLoading(false);
    }
  }, [filters, filterQuery, offset, sortBy, sortOrder]);

  useEffect(() => {
    const controller = new AbortController();
    void loadObjects(controller.signal);
    return () => controller.abort();
  }, [loadObjects]);

  useEffect(() => {
    const controller = new AbortController();
    apiGet<FilterOptions>("/satellites/filters", controller.signal)
      .then(setFilterOptions)
      .catch((cause: unknown) => {
        if (!(cause instanceof DOMException && cause.name === "AbortError")) {
          setFilterOptionsError(readError(cause));
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (tab !== "orbit") return;
    const controller = new AbortController();
    setError("");
    setViewLoading(true);
    apiGet<OrbitProfile>(`/analytics/satellites/orbit-profile?limit=300&${filterQuery}`, controller.signal)
      .then(setProfile)
      .catch((cause: unknown) => {
        if (!(cause instanceof DOMException && cause.name === "AbortError")) setError(readError(cause));
      })
      .finally(() => setViewLoading(false));
    return () => controller.abort();
  }, [filterQuery, refreshKey, tab]);

  useEffect(() => {
    if (tab !== "analysis") return;
    const controller = new AbortController();
    setError("");
    setViewLoading(true);
    const dimensions = ["launch_year", "object_type", "country"] as const;
    Promise.all(dimensions.map(async (dimension) => [
      dimension,
      await apiGet<Distribution[]>(`/analytics/satellites/distribution?dimension=${dimension}&${filterQuery}`, controller.signal),
    ] as const))
      .then((entries) => setDistributions(Object.fromEntries(entries)))
      .catch((cause: unknown) => {
        if (!(cause instanceof DOMException && cause.name === "AbortError")) setError(readError(cause));
      })
      .finally(() => setViewLoading(false));
    return () => controller.abort();
  }, [filterQuery, refreshKey, tab]);

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    const firstYear = Number(draft.launch_year_start);
    const lastYear = Number(draft.launch_year_end);
    if (draft.launch_year_start && draft.launch_year_end && firstYear > lastYear) {
      setError("The launch year start must be less than or equal to the end year.");
      return;
    }
    setError("");
    setOffset(0);
    setFilters({ ...draft, search: draft.search.trim(), country: draft.country.trim(), object_type: draft.object_type.trim() });
  }

  function changeSort(field: SortField) {
    setOffset(0);
    if (sortBy === field) setSortOrder((current) => current === "asc" ? "desc" : "asc");
    else {
      setSortBy(field);
      setSortOrder("asc");
    }
  }

  function updateDraft(key: keyof Filters, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  return <div className="catalog-page">
    <section className="catalog-intro">
      <div className="catalog-title-copy">
        <div className="catalog-eyebrow"><span /> OBJECT DIRECTORY / SATCAT</div>
        <h1>Satellite <em>catalog</em></h1>
        <p>Explore the cataloged objects around Earth—from payloads and rocket bodies to debris. Filter the records, compare their orbital characteristics, and examine how the catalog changes across time and attribution.</p>
      </div>
      <div className="catalog-source">SOURCE<br /><strong>SPACE-TRACK / SATCAT</strong></div>
    </section>

    <section className="catalog-field-guide" aria-label="Catalog and orbital terms explained">
      <div className="field-guide-heading"><span>START HERE</span><strong>WHAT THESE RECORDS MEAN</strong></div>
      <div className="field-guide-grid">
        <article><b>PAYLOAD</b><p>A spacecraft or instrument sent to carry out a mission.</p></article>
        <article><b>ROCKET BODY</b><p>A launch vehicle stage or other launch hardware left in orbit.</p></article>
        <article><b>DEBRIS</b><p>Human-made objects in orbit that are fragments or no longer functioning as a payload.</p></article>
        <article><b>PERIGEE</b><p>The closest point to Earth in an object’s orbit.</p></article>
        <article><b>APOGEE</b><p>The farthest point from Earth in an object’s orbit.</p></article>
        <article><b>INCLINATION</b><p>The tilt of the orbital plane measured from Earth’s equator.</p></article>
      </div>
    </section>

    <section className="catalog-summary" aria-label="Filtered catalog summary">
      <div><span>OBJECTS MATCHING FILTERS</span><RollingCounter value={summary?.total ?? null} /></div>
      <div><span>WITH A DECAY DATE</span><RollingCounter value={summary?.with_decay_date ?? null} /></div>
      <div><span>WITHOUT A DECAY DATE</span><RollingCounter value={summary?.without_decay_date ?? null} /></div>
      <small>“No decay date” does not confirm an object is operational or currently in orbit.</small>
    </section>

    <form className="catalog-filters" onSubmit={applyFilters}>
      <label className="catalog-search">SEARCH NAME, NORAD ID, OR DESIGNATOR<input value={draft.search} onChange={(event) => updateDraft("search", event.target.value)} placeholder="e.g. ISS or 25544" /></label>
      <label className="country-filter">COUNTRY<select value={draft.country} onChange={(event) => updateDraft("country", event.target.value)}><option value="">All countries</option>{filterOptions?.countries.map((country) => <option key={country} value={country}>{country}</option>)}</select></label>
      <label>OBJECT TYPE<select value={draft.object_type} onChange={(event) => updateDraft("object_type", event.target.value)}><option value="">All types</option>{filterOptions?.object_types.map((objectType) => <option key={objectType} value={objectType}>{objectType}</option>)}</select></label>
      <label>FROM YEAR<select value={draft.launch_year_start} onChange={(event) => updateDraft("launch_year_start", event.target.value)}><option value="">Any year</option>{filterOptions?.launch_years.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>
      <label>TO YEAR<select value={draft.launch_year_end} onChange={(event) => updateDraft("launch_year_end", event.target.value)}><option value="">Any year</option>{filterOptions?.launch_years.map((year) => <option key={year} value={year}>{year}</option>)}</select></label>
      <label>DECAY STATUS<select value={draft.has_decayed} onChange={(event) => updateDraft("has_decayed", event.target.value)}><option value="">All records</option><option value="false">No decay date</option><option value="true">Decay date recorded</option></select></label>
      <div className="catalog-filter-actions"><button type="submit" className="catalog-apply">APPLY FILTERS <span>→</span></button><button type="button" className="catalog-clear" onClick={() => { setDraft(EMPTY_FILTERS); setFilters(EMPTY_FILTERS); setOffset(0); }}>CLEAR</button></div>
    </form>
    {filterOptionsError && <p className="catalog-filter-note">Could not load filter options: {filterOptionsError}</p>}

    <div className="catalog-tablist" role="tablist" aria-label="Catalog views">
      <button role="tab" aria-selected={tab === "objects"} className={tab === "objects" ? "selected" : ""} onClick={() => setTab("objects")}>01 / OBJECTS</button>
      <button role="tab" aria-selected={tab === "orbit"} className={tab === "orbit" ? "selected" : ""} onClick={() => setTab("orbit")}>02 / ORBIT PROFILE</button>
      <button role="tab" aria-selected={tab === "analysis"} className={tab === "analysis" ? "selected" : ""} onClick={() => setTab("analysis")}>03 / ANALYSIS</button>
      <span className="catalog-active-filter">{Object.values(filters).filter(Boolean).length ? `${Object.values(filters).filter(Boolean).length} FILTERS ACTIVE` : "FULL CATALOG"}</span>
    </div>

    {error && <div className="catalog-error" role="alert">DATA REQUEST FAILED · {error} <button onClick={() => tab === "objects" ? void loadObjects() : setRefreshKey((value) => value + 1)}>RETRY</button></div>}

    {tab === "objects" && <section className="catalog-view catalog-fade-in" role="tabpanel">
      <div className="catalog-view-heading"><div><span>CATALOG RECORDS</span><h2>Objects</h2></div><small>{rows ? `${formatNumber(rows.total)} MATCHING RECORDS` : "LOADING RECORDS"}</small></div>
      {loading && !rows ? <div className="catalog-state">CONNECTING TO CATALOG…</div> : rows && rows.items.length === 0 ? <div className="catalog-state">No catalog records match these filters.</div> : rows && <>
        <div className="catalog-table-scroll"><table className="catalog-table"><thead><tr>
          <SortHeader label="OBJECT" field="object_name" activeField={sortBy} order={sortOrder} onSort={changeSort} />
          <SortHeader label="OBJECT TYPE" field="object_type" activeField={sortBy} order={sortOrder} onSort={changeSort} />
          <SortHeader label="COUNTRY" field="country" activeField={sortBy} order={sortOrder} onSort={changeSort} />
          <SortHeader label="LAUNCH DATE" field="launch_date" activeField={sortBy} order={sortOrder} onSort={changeSort} />
          <SortHeader label="ORBIT / PERIGEE" field="perigee_km" activeField={sortBy} order={sortOrder} onSort={changeSort} />
          <SortHeader label="DECAY DATE" field="decay_date" activeField={sortBy} order={sortOrder} onSort={changeSort} />
        </tr></thead><tbody>
          {rows.items.map((item) => <tr key={item.norad_cat_id}>
            <td><strong>{item.object_name || "UNKNOWN OBJECT"}</strong><small>NORAD {item.norad_cat_id} <i>·</i> {item.international_designator || "NO DESIGNATOR"}</small></td>
            <td><span className={`catalog-type ${objectTypeTone(item.object_type)}`}>{item.object_type || "UNKNOWN"}</span></td><td>{item.country || "—"}</td>
            <td>{formatDate(item.launch_date)}</td>
            <td>{item.perigee_km == null || item.apogee_km == null ? "—" : <><strong>{formatNumber(item.perigee_km)} / {formatNumber(item.apogee_km)} km</strong><small>PERIGEE / APOGEE{item.inclination_deg == null ? "" : ` · ${formatNumber(item.inclination_deg)}° INC.`}</small></>}</td>
            <td>{formatDate(item.decay_date)}</td>
          </tr>)}
        </tbody></table></div>
        <div className="catalog-pagination"><span>SHOWING {offset + 1}–{Math.min(offset + rows.items.length, rows.total)} OF {formatNumber(rows.total)}</span><div><button disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>← PREVIOUS</button><button disabled={offset + PAGE_SIZE >= rows.total || loading} onClick={() => setOffset(offset + PAGE_SIZE)}>NEXT →</button></div></div>
      </>}
    </section>}

    {tab === "orbit" && <section className="catalog-view catalog-fade-in" role="tabpanel">
      <div className="catalog-view-heading"><div><span>RECORDED ORBITAL ELEMENTS</span><h2>Perigee / apogee profile</h2></div><small>{profile ? `${formatNumber(profile.sampled)} OF ${formatNumber(profile.total_available)} PLOTTED` : "LOADING PROFILE"}</small></div>
      <p className="orbit-explainer">This top-down schematic places Earth at the center and draws an orbit path for each sampled catalog record. Perigee sets the closest part of the path, apogee sets the farthest, and inclination changes how flattened the path appears from above.</p>
      {viewLoading ? <div className="catalog-state">BUILDING ORBIT VIEW FROM CATALOG RECORDS…</div> : profile && profile.items.length > 0 ? <OrbitPlot profile={profile} /> : <div className="catalog-state">{error ? "Orbit profile could not be loaded." : "No matching records include all three plotted orbit values."}</div>}
      <p className="catalog-caveat">Paths use real catalog perigee, apogee, and inclination values. Altitude is compressed so low and high orbits remain visible. Space-Track SATCAT does not provide the full orbital orientation or live position here, so path directions and object positions are schematic. Showing {profile ? `${formatNumber(profile.sampled)} of ${formatNumber(profile.total_available)}` : "a sample of"} matching records with complete orbital values.</p>
    </section>}

    {tab === "analysis" && <section className="catalog-analysis catalog-fade-in" role="tabpanel">
      <div className="catalog-analysis-intro"><span>FILTERED DATA / CATALOG ATTRIBUTION</span><h2>Read the distribution.</h2><p>These views describe the records that match your filters. Country is the SATCAT attribution field; it is not an ownership or control determination.</p></div>
      <div className="catalog-distribution-grid">
        <DistributionPanel title="Launches by year" kicker="TEMPORAL" rows={distributions.launch_year ?? []} loading={viewLoading} />
        <DistributionPanel title="Objects by type" kicker="CATEGORICAL" rows={distributions.object_type ?? []} loading={viewLoading} />
        <DistributionPanel title="Catalog country" kicker="ATTRIBUTION" rows={distributions.country ?? []} loading={viewLoading} />
      </div>
    </section>}

    <footer className="catalog-footnote">DATA: SPACE-TRACK SATCAT <span>·</span> FILTERS APPLY ACROSS ALL THREE VIEWS</footer>
  </div>;
}

function RollingCounter({ value }: { value: number | null }) {
  const finalValue = value === null ? "—" : formatNumber(value);
  const [display, setDisplay] = useState(finalValue);

  useEffect(() => {
    if (value === null) {
      setDisplay("—");
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(finalValue);
      return;
    }

    const duration = Math.min(3000, 1700 + Math.log10(value + 1) * 220);
    let frameId = 0;
    let startedAt: number | null = null;
    setDisplay(formatNumber(0));
    const countUp = (now: number) => {
      startedAt ??= now;
      const progress = Math.min((now - startedAt) / duration, 1);
      const easedProgress = 1 - (1 - progress) ** 5;
      setDisplay(formatNumber(Math.floor(value * easedProgress)));
      if (progress < 1) frameId = window.requestAnimationFrame(countUp);
      else setDisplay(finalValue);
    };
    frameId = window.requestAnimationFrame(countUp);
    return () => window.cancelAnimationFrame(frameId);
  }, [finalValue, value]);

  return <strong className="rolling-counter" aria-label={value === null ? "Loading count" : finalValue}>{display}</strong>;
}

function SortHeader({
  label,
  field,
  activeField,
  order,
  onSort,
}: {
  label: string;
  field: SortField;
  activeField: SortField | null;
  order: "asc" | "desc";
  onSort: (field: SortField) => void;
}) {
  const active = activeField === field;
  return <th aria-sort={active ? order === "asc" ? "ascending" : "descending" : "none"}>
    <button type="button" className="catalog-sort-button" onClick={() => onSort(field)}>
      {label}<span aria-hidden="true">{active ? order === "asc" ? "↑" : "↓" : "↕"}</span>
    </button>
  </th>;
}

function OrbitPlot({ profile }: { profile: OrbitProfile }) {
  const width = 760;
  const height = 620;
  const centerX = width / 2;
  const centerY = 300;
  const earthRadius = 39;
  const altitudeRadius = (altitude: number) => earthRadius + 12
    + (Math.log1p(Math.max(0, altitude) / 200) / Math.log1p(45_000 / 200)) * 215;
  const referenceRings = [
    { label: "LEO · 2,000 KM", radius: altitudeRadius(2_000) },
    { label: "GEO · 35,786 KM", radius: altitudeRadius(35_786) },
  ];
  return <div className="orbit-plot-wrap">
    <svg className="orbit-plot" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Schematic top-down view of sampled catalog orbits around Earth">
      <defs>
        <radialGradient id="catalog-earth-shade" cx="34%" cy="28%" r="75%"><stop offset="0" stopColor="#183d59" /><stop offset=".72" stopColor="#092035" /><stop offset="1" stopColor="#03080d" /></radialGradient>
        <clipPath id="catalog-earth-clip"><circle cx={centerX} cy={centerY} r={earthRadius} /></clipPath>
      </defs>
      {referenceRings.map((ring) => <g key={ring.label}><circle cx={centerX} cy={centerY} r={ring.radius} className="orbit-reference-ring" /><text x={centerX + ring.radius + 5} y={centerY - 4} className="orbit-ring-label">{ring.label}</text></g>)}
      {profile.items.map((point) => {
        const perigee = altitudeRadius(point.perigee_km);
        const apogee = altitudeRadius(point.apogee_km);
        const semiMajor = (perigee + apogee) / 2;
        const focalOffset = (apogee - perigee) / 2;
        const inclination = Math.max(0, Math.min(180, point.inclination_deg)) * Math.PI / 180;
        const semiMinor = Math.max(1, Math.sqrt(perigee * apogee) * Math.abs(Math.cos(inclination)));
        // SATCAT lacks RAAN, so spread schematic orbital planes deterministically.
        const angle = ((point.norad_cat_id * 137.507764) % 360 + 360) % 360;
        const radians = angle * Math.PI / 180;
        const orbitX = centerX + focalOffset * Math.cos(radians);
        const orbitY = centerY + focalOffset * Math.sin(radians);
        const type = (point.object_type ?? "").toUpperCase();
        const tone = type.includes("PAYLOAD") ? "payload" : type.includes("ROCKET") ? "rocket" : type.includes("DEBRIS") ? "debris" : "other";
        return <ellipse key={point.norad_cat_id} cx={orbitX} cy={orbitY} rx={semiMajor} ry={semiMinor} transform={`rotate(${angle} ${orbitX} ${orbitY})`} className={`orbit-path ${tone}`}><title>{`${point.object_name || "Unknown"} · NORAD ${point.norad_cat_id} · perigee ${formatNumber(point.perigee_km)} km · apogee ${formatNumber(point.apogee_km)} km · inclination ${formatNumber(point.inclination_deg)}°`}</title></ellipse>;
      })}
      <circle cx={centerX} cy={centerY} r={earthRadius + 3} className="earth-atmosphere" />
      <circle cx={centerX} cy={centerY} r={earthRadius} fill="url(#catalog-earth-shade)" className="catalog-earth" />
      <g clipPath="url(#catalog-earth-clip)" className="catalog-earth-land">
        <path d={`M${centerX-31} ${centerY-19}l9-7 13 4 5 8-5 5-9 1-4 11-7 4-5-8-8-3 2-9z`} />
        <path d={`M${centerX+2} ${centerY-28}l13 2 5 7 12 2 8 9-8 4-12-4-5 8-8-1-3-10-9-5z`} />
        <path d={`M${centerX+8} ${centerY+5}l10-2 8 7-4 13-8 12-5-7 2-11-8-5z`} />
        <path d={`M${centerX-34} ${centerY+3}l9-5 9 3 2 9-5 12-8 8-5-7 3-11z`} />
      </g>
      <text x={centerX} y={height - 23} textAnchor="middle" className="orbit-view-label">NORTH-POLE VIEW · EARTH CENTER</text>
    </svg>
    <div className="orbit-legend"><span><i className="payload" /> PAYLOAD</span><span><i className="rocket" /> ROCKET BODY</span><span><i className="debris" /> DEBRIS</span><span><i className="other" /> OTHER / UNKNOWN</span></div>
  </div>;
}

function DistributionPanel({ title, kicker, rows, loading }: { title: string; kicker: string; rows: Distribution[]; loading: boolean }) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return <article className="catalog-distribution">
    <span>{kicker}</span><h3>{title}</h3>
    {loading ? <p className="distribution-empty">Calculating from matching records…</p> : rows.length ? <ol>{rows.map((row, index) => <li key={row.category}><span className="distribution-rank">{String(index + 1).padStart(2, "0")}</span><div className="distribution-main"><div><strong>{row.category}</strong><small>{formatNumber(row.count)}</small></div><i><b style={{ width: `${(row.count / max) * 100}%` }} /></i></div></li>)}</ol> : <p className="distribution-empty">No matching values available.</p>}
  </article>;
}
