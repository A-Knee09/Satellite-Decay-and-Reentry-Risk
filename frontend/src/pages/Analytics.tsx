import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar, BarChart, Brush, CartesianGrid, Cell, Legend, Line, LineChart, ResponsiveContainer,
  Scatter, ScatterChart, Tooltip, XAxis, YAxis,
} from "recharts";
import { ComposableMap, Geographies, Geography } from "react-simple-maps";
import * as isoCountries from "i18n-iso-countries";
import { feature } from "topojson-client";
import type { Topology } from "topojson-specification";
import worldTopology from "world-atlas/countries-110m.json";
import { apiGet, formatDate, formatNumber, type CountryCount, type YearCount } from "../api";
import { EmptyState, ErrorState, LoadingState } from "../components/States";

type View = "trends" | "countries" | "orbit" | "mix" | "coverage";
type FilterOptions = { countries: string[]; object_types: string[]; launch_years: number[] };
type TypeLifetime = { object_type: string; objects: number; median_days: number; mean_days: number };
type LifetimeCategory = { category: string; objects: number; median_days: number; mean_days: number };
type OrbitPoint = {
  norad_cat_id: number; object_name: string | null; object_type: string | null;
  lifetime_days: number; perigee_km: number; apogee_km: number; inclination_deg: number;
};
type LifetimeAnalysis = { measured_objects: number; median_lifetime_days: number | null; by_object_type: TypeLifetime[]; by_rcs_size: LifetimeCategory[]; orbit_sample: OrbitPoint[] };
type Composition = { year: number; object_type: string; altitude_band: string; count: number };
type Coverage = { fields: Array<{ name: string; available: number; total: number }>; latest_catalog_sync: string | null; snapshots: Array<{ captured_at: string; record_count: number; source: string }> };
type Trend = YearCount & { rolling: number | null; cumulative: number; yoy: number | null; yoy_pct: number | null; acceleration: number | null };
type CountryTrend = { year: number; launches: number; decays: number };
type Filters = { object_type: string; launch_year_start: string; launch_year_end: string };
const EMPTY: Filters = { object_type: "", launch_year_start: "", launch_year_end: "" };
const COLORS: Record<string, string> = { PAYLOAD: "#79b9ff", "ROCKET BODY": "#ff9b72", DEBRIS: "#f4d27a", UNKNOWN: "#b5a0ff" };
const BAND_COLORS: Record<string, string> = { "Below 2,000 km": "#79b9ff", "2,000–35,786 km": "#b5a0ff", "Near GEO altitude": "#f4d27a", "Above 36,000 km": "#ff9b72", "Unknown orbit": "#888" };
const worldData = worldTopology as unknown as Topology;
const WORLD_GEOGRAPHIES = feature(worldData, worldData.objects.countries);

export default function Analytics() {
  const [view, setView] = useState<View>("trends");
  const [options, setOptions] = useState<FilterOptions | null>(null);
  const [country, setCountry] = useState("");
  const [draft, setDraft] = useState(EMPTY);
  const [filters, setFilters] = useState(EMPTY);
  const [years, setYears] = useState<YearCount[]>([]);
  const [months, setMonths] = useState<Array<{ month: number; count: number }>>([]);
  const [countryRows, setCountryRows] = useState<CountryCount[]>([]);
  const [catalogCountries, setCatalogCountries] = useState<CountryCount[]>([]);
  const [countryTrend, setCountryTrend] = useState<CountryTrend[]>([]);
  const [composition, setComposition] = useState<Composition[]>([]);
  const [lifetime, setLifetime] = useState<LifetimeAnalysis | null>(null);
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [chartMode, setChartMode] = useState<"trend" | "change" | "percent" | "cumulative">("trend");

  const lifetimeQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (country) params.set("country", country);
    Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
    return params.toString();
  }, [country, filters]);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ start_year: "1999", end_year: "2100" });
      if (country) params.set("country", country);
      const [yearRows, monthRows, decayRanks, catalogRanks, mix, life] = await Promise.all([
        apiGet<YearCount[]>(`/analytics/decays/by-year?${params}`, signal),
        apiGet<Array<{ month: number; count: number }>>(`/analytics/decays/by-month?${params}`, signal),
        apiGet<CountryCount[]>("/analytics/decays/by-country?limit=250", signal),
        apiGet<CountryCount[]>("/analytics/satellites/by-country?limit=12", signal),
        apiGet<Composition[]>(`/analytics/decays/composition?${params}`, signal),
        apiGet<LifetimeAnalysis>(`/analytics/satellites/lifetimes${lifetimeQuery ? `?${lifetimeQuery}` : ""}`, signal),
      ]);
      setYears(yearRows); setMonths(monthRows); setCountryRows(decayRanks); setCatalogCountries(catalogRanks); setComposition(mix); setLifetime(life);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "The analysis request failed.");
    } finally { setLoading(false); }
  }, [country, lifetimeQuery]);

  useEffect(() => {
    const controller = new AbortController();
    apiGet<FilterOptions>("/satellites/filters", controller.signal).then(setOptions).catch(() => undefined);
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    apiGet<Coverage>("/analytics/satellites/coverage", controller.signal).then(setCoverage).catch(() => undefined);
    return () => controller.abort();
  }, []);
  useEffect(() => { const controller = new AbortController(); void load(controller.signal); return () => controller.abort(); }, [load]);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ start_year: "1999", end_year: "2100" });
    if (country) params.set("country", country);
    Promise.all([
      apiGet<YearCount[]>(`/analytics/satellites/by-launch-year?${params}`, controller.signal),
      apiGet<YearCount[]>(`/analytics/decays/by-year?${params}`, controller.signal),
    ]).then(([launches, decays]) => {
      const map = new Map<number, CountryTrend>();
      launches.forEach((row) => map.set(row.year, { year: row.year, launches: row.count, decays: 0 }));
      decays.forEach((row) => map.set(row.year, { ...map.get(row.year), year: row.year, launches: map.get(row.year)?.launches ?? 0, decays: row.count }));
      const lastYear = Math.max(1999, ...map.keys());
      setCountryTrend(Array.from({ length: lastYear - 1999 + 1 }, (_, index) => {
        const year = 1999 + index; return map.get(year) ?? { year, launches: 0, decays: 0 };
      }));
    }).catch((cause: unknown) => { if (!(cause instanceof DOMException && cause.name === "AbortError")) setError(cause instanceof Error ? cause.message : "Country trend failed."); });
    return () => controller.abort();
  }, [country]);

  const trendData = useMemo(() => {
    let cumulative = 0;
    const lastYear = Math.max(1999, ...years.map((row) => row.year));
    const counts = new Map(years.map((row) => [row.year, row.count]));
    const rows: Trend[] = Array.from({ length: lastYear - 1999 + 1 }, (_, index) => ({ year: 1999 + index, count: counts.get(1999 + index) ?? 0, rolling: null, cumulative: 0, yoy: null, yoy_pct: null, acceleration: null }));
    rows.forEach((row, index) => {
      cumulative += row.count; row.cumulative = cumulative;
      if (index > 0) {
        row.yoy = row.count - rows[index - 1].count;
        row.yoy_pct = rows[index - 1].count ? row.yoy / rows[index - 1].count * 100 : null;
      }
      if (index > 0 && index < rows.length - 1) row.rolling = (rows[index - 1].count + row.count + rows[index + 1].count) / 3;
    });
    rows.forEach((row, index) => {
      if (index >= 3 && row.yoy !== null && rows[index - 1].yoy !== null && rows[index - 2].yoy !== null) {
        row.acceleration = (row.yoy + (rows[index - 1].yoy ?? 0) + (rows[index - 2].yoy ?? 0)) / 3;
      }
    });
    return rows;
  }, [years]);
  const eraStats = useMemo(() => {
    if (!trendData.length) return [];
    const throughYear = Math.min(trendData.at(-1)?.year ?? 1999, new Date().getUTCFullYear() - 1);
    return [2000, 2010, 2020].flatMap((start) => {
      const end = Math.min(start + 9, throughYear);
      if (end < start) return [];
      const rows = trendData.filter((row) => row.year >= start && row.year <= end);
      const total = rows.reduce((sum, row) => sum + row.count, 0);
      return [{ era: `${start}s`, total, years: end - start + 1, average: total / (end - start + 1), through: end }];
    });
  }, [trendData]);
  const typeTotals = useMemo(() => aggregate(composition, "object_type"), [composition]);
  const bandTotals = useMemo(() => aggregate(composition, "altitude_band"), [composition]);
  const maxMedian = Math.max(...(lifetime?.by_object_type.flatMap((item) => [item.median_days, item.mean_days]) ?? []), ...(lifetime?.by_rcs_size.flatMap((item) => [item.median_days, item.mean_days]) ?? []), 1);

  function applyFilters() {
    if (draft.launch_year_start && draft.launch_year_end && Number(draft.launch_year_start) > Number(draft.launch_year_end)) {
      setError("Launch year start must be less than or equal to launch year end."); return;
    }
    setError(""); setFilters(draft);
  }
  function clearFilters() { setDraft(EMPTY); setFilters(EMPTY); setError(""); }

  if (loading && !years.length && !lifetime) return <div className="analysis-page"><LoadingState message="Loading analysis from the Space-Track catalog…" /></div>;
  if (error && !years.length && !lifetime) return <div className="analysis-page"><ErrorState message={error} onRetry={() => void load()} /></div>;
  const peak = trendData.reduce<Trend | null>((best, row) => !best || row.count > best.count ? row : best, null);
  const strongestRolling = trendData.reduce<Trend | null>((best, row) => row.rolling !== null && (!best || row.rolling > (best.rolling ?? 0)) ? row : best, null);
  const strongestAcceleration = trendData.reduce<Trend | null>((best, row) => row.acceleration !== null && (!best || row.acceleration > (best.acceleration ?? -Infinity)) ? row : best, null);

  return <div className="analysis-page">
    <header className="analysis-intro">
      <div className="analysis-eyebrow"><span /> DATA RELATIONSHIPS / SPACE-TRACK</div>
      <h1>Analysis</h1>
      <p>Explore how reentry activity changes over time, how catalog attribution varies by country, and what recorded orbit and object fields can tell us about decay histories.</p>
    </header>
    <div className="analysis-global-filter"><label>COUNTRY ATTRIBUTION<select value={country} onChange={(event) => setCountry(event.target.value)}><option value="">All countries</option>{options?.countries.map((item) => <option key={item}>{item}</option>)}</select></label><span>Country is Space-Track catalog attribution; it does not establish ownership or responsibility.</span></div>
    <nav className="analysis-tabs" aria-label="Analysis topics" role="tablist">
      {([ ["trends", "01 / TRENDS"], ["countries", "02 / COUNTRY ACTIVITY"], ["orbit", "03 / ORBIT & LIFETIME"], ["mix", "04 / OBJECT MIX"], ["coverage", "05 / DATA COVERAGE"] ] as Array<[View, string]>).map(([id, label]) => <button key={id} role="tab" aria-selected={view === id} className={view === id ? "selected" : ""} onClick={() => setView(id)}>{label}</button>)}
    </nav>
    {error && <p className="analysis-error" role="status">Analysis notice: {error}. Showing the last successful data.</p>}

    <div key={view} className="catalog-fade-in">
    {view === "trends" && <>
      <section className="analysis-takeaway"><span>WHAT THE DATA SHOWS</span><p>{peak ? `From 1999 onward, the busiest recorded decay year is ${peak.year} (${formatNumber(peak.count)} events).` : "No decay events match this selection."} {strongestRolling ? `The highest centered three-year average is ${formatNumber(Math.round(strongestRolling.rolling ?? 0))} events per year around ${strongestRolling.year}.` : ""} {strongestAcceleration ? `The highest three-year mean year-on-year change is for the window ending in ${strongestAcceleration.year} (${formatNumber(Math.round(strongestAcceleration.acceleration ?? 0))} events/year).` : ""}</p><small>Calculated from the selected country and the current database response.</small></section>
      <section className="analysis-section"><div className="analysis-heading"><div><span>YEARLY ACTIVITY / 1999 ONWARD</span><h2>How has recorded decay activity changed?</h2></div><small>{country || "ALL ATTRIBUTIONS"}</small></div><p className="analysis-explainer">Bars show the number of recorded decay events in each calendar year. The line smooths adjacent years to make sustained changes easier to see. Use the chart’s lower handles to zoom into a time range.</p>
        <div className="analysis-mode-buttons">{([["trend", "Annual + 3-year average"], ["change", "Year-on-year count change"], ["percent", "Year-on-year percent change"], ["cumulative", "Cumulative events"]] as const).map(([mode, label]) => <button className={chartMode === mode ? "active" : ""} key={mode} onClick={() => setChartMode(mode)}>{label}</button>)}</div>
        {trendData.length ? <div className="analysis-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={trendData} margin={{ top: 16, right: 20, left: 5, bottom: 8 }}><CartesianGrid stroke="#333" strokeDasharray="3 5"/><XAxis dataKey="year" tick={{ fill: "#aaa", fontSize: 11 }} axisLine={{ stroke: "#666" }} tickLine={{ stroke: "#666" }}/><YAxis tick={{ fill: "#aaa", fontSize: 11 }} axisLine={{ stroke: "#666" }} tickLine={{ stroke: "#666" }} width={55}/><Tooltip contentStyle={{ background: "#090909", border: "1px solid #555", color: "#fff", fontFamily: "Rubik" }} labelStyle={{ color: "#fff" }} formatter={(value) => value == null ? "No prior-year baseline" : `${formatNumber(Number(value))}${chartMode === "percent" ? "%" : ""}`}/><Legend wrapperStyle={{ color: "#bbb", fontSize: 11 }}/>{chartMode === "trend" && <><Line type="monotone" dataKey="count" name="Annual events" stroke="#ff9b72" strokeWidth={2} dot={false}/><Line type="monotone" dataKey="rolling" name="Centered 3-year mean" stroke="#79b9ff" strokeWidth={2} dot={false} connectNulls/></>}{chartMode === "change" && <Bar dataKey="yoy" name="Count change vs prior year" fill="#b5a0ff">{trendData.map((row) => <Cell key={row.year} fill={(row.yoy ?? 0) >= 0 ? "#79b9ff" : "#ff777f"}/>)}</Bar>}{chartMode === "percent" && <Bar dataKey="yoy_pct" name="Percent change vs prior year" fill="#b5a0ff">{trendData.map((row) => <Cell key={row.year} fill={(row.yoy_pct ?? 0) >= 0 ? "#79b9ff" : "#ff777f"}/>)}</Bar>}{chartMode === "cumulative" && <Line type="monotone" dataKey="cumulative" name="Cumulative events" stroke="#f4d27a" strokeWidth={2} dot={false}/>}<Brush dataKey="year" height={24} stroke="#777" fill="#111" travellerWidth={8}/></LineChart></ResponsiveContainer></div> : <EmptyState title="No yearly decay records for this selection"/>}
        <p className="analysis-explainer">Year-on-year change is a difference in counts, not a decay probability. The cumulative view counts events recorded since 1999; it does not measure the amount of debris remaining in orbit.</p>
      </section>
      <section className="analysis-section"><div className="analysis-heading"><div><span>MONTH OF YEAR / SELECTED PERIOD</span><h2>Do recorded decays cluster in a season?</h2></div><small>MONTHLY TOTALS</small></div><p className="analysis-explainer">This groups events by calendar month across all years from 1999 onward. Unequal monthly totals can reflect chance and data coverage; they do not by themselves establish a seasonal cause.</p><div className="analysis-months">{monthNames.map((name, index) => { const count = months.find((row) => row.month === index + 1)?.count ?? 0; const max = Math.max(...months.map((row) => row.count), 1); return <div key={name} title={`${name}: ${formatNumber(count)}`}><span>{formatNumber(count)}</span><i style={{ height: `${Math.max(2, count / max * 100)}%` }}/><small>{name.slice(0, 3)}</small></div>; })}</div></section>
      <section className="analysis-section"><div className="analysis-heading"><div><span>ERA COMPARISON / COMPLETE CALENDAR YEARS</span><h2>How does average annual activity compare by decade?</h2></div><small>EVENTS PER YEAR</small></div><p className="analysis-explainer">The bars use the average per calendar year, so a partial decade is not compared by its raw total against a full decade. The latest incomplete calendar year is excluded from this comparison.</p><div className="analysis-era-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={eraStats} margin={{ top: 14, right: 22, left: 5, bottom: 12 }}><CartesianGrid stroke="#333" strokeDasharray="3 5"/><XAxis dataKey="era" tick={{ fill: "#ccc", fontSize: 12 }} axisLine={{ stroke: "#666" }}/><YAxis tick={{ fill: "#aaa", fontSize: 11 }} axisLine={{ stroke: "#666" }} width={55}/><Tooltip contentStyle={{ background: "#090909", border: "1px solid #555", color: "#fff" }} formatter={(value) => formatNumber(Number(value))}/><Bar dataKey="average" name="Average events / year" fill="#79b9ff" radius={[3,3,0,0]}>{eraStats.map((row) => <Cell key={row.era} fill="#79b9ff"/> )}</Bar></BarChart></ResponsiveContainer></div>{eraStats.length > 0 && <div className="analysis-era-coverage">{eraStats.map((row) => <span key={row.era}>{row.era}: {row.years} years through {row.through}</span>)}</div>}</section>
    </>}

    {view === "countries" && <>
      <section className="analysis-takeaway"><span>HOW TO READ THIS COMPARISON</span><p>The launch series counts catalog objects by launch year; the decay series counts recorded reentry events by decay year. They are different event populations, not a same-year survival comparison.</p><small>Country attribution comes from the source records and can represent a state, organization, or catalog code.</small></section>
      <section className="analysis-section"><div className="analysis-heading"><div><span>COUNTRY ATTRIBUTION / RECORDED REENTRIES</span><h2>Where are decay records attributed?</h2></div></div><p className="analysis-explainer">Brighter countries have more decay records. Select one to filter the timeline below. Some source codes describe organizations or regions, so they appear separately.</p><CountryMap data={countryRows} selected={country} onSelect={setCountry}/></section>
      <section className="analysis-section"><div className="analysis-heading"><div><span>CATALOG OBJECTS LAUNCHED VS RECORDED DECAYS</span><h2>Country activity through time</h2></div><small>{country || "ALL ATTRIBUTIONS"}</small></div><p className="analysis-explainer">Choose one catalog country code above to follow its activity. The separate date fields matter: launch counts use launch date, while decay counts use decay date.</p>{countryTrend.length ? <div className="analysis-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={countryTrend} margin={{ top: 16, right: 20, left: 5, bottom: 8 }}><CartesianGrid stroke="#333" strokeDasharray="3 5"/><XAxis dataKey="year" tick={{ fill: "#aaa", fontSize: 11 }} axisLine={{ stroke: "#666" }}/><YAxis tick={{ fill: "#aaa", fontSize: 11 }} axisLine={{ stroke: "#666" }} width={55}/><Tooltip contentStyle={{ background: "#090909", border: "1px solid #555", color: "#fff", fontFamily: "Rubik" }} formatter={(value) => formatNumber(Number(value))}/><Legend wrapperStyle={{ color: "#bbb", fontSize: 11 }}/><Line type="monotone" dataKey="launches" name="Catalog objects by launch year" stroke="#79b9ff" strokeWidth={2} dot={false}/><Line type="monotone" dataKey="decays" name="Recorded decay events by year" stroke="#ff9b72" strokeWidth={2} dot={false}/><Brush dataKey="year" height={24} stroke="#777" fill="#111" travellerWidth={8}/></LineChart></ResponsiveContainer></div> : <EmptyState title="No country timeline available"/>}</section>
      <section className="analysis-rank-grid"><Rank title="Top global attributions by recorded decays" data={countryRows} note="All countries. Events in the decay feed; attribution is not proof of responsibility."/><Rank title="Top global catalog attributions" data={catalogCountries} note="All countries. Catalog object records, not distinct launches or current active spacecraft."/></section>
      <p className="analysis-method"><strong>GEOPOLITICAL LIMIT</strong> These views describe Space-Track attribution fields. They do not identify ownership, operators, launch providers, control, or responsibility for creating debris. ESA is not necessarily a country code in SATCAT and is not combined into one entity here.</p>
    </>}

    {view === "orbit" && <>
      <section className="analysis-guide"><div><span>THE COHORT</span><p>Catalog objects with a valid launch date and recorded decay date.</p></div><div><span>THE ORBIT VALUES</span><p>Perigee and inclination from the catalog snapshot stored for that object.</p></div><div><span>THE LIMIT</span><p>No decay date does not confirm an object is active. These are not survival estimates for active objects.</p></div></section>
      <section className="analysis-filters"><label>OBJECT CLASS<select value={draft.object_type} onChange={(event) => setDraft({ ...draft, object_type: event.target.value })}><option value="">All classes</option>{options?.object_types.map((item) => <option key={item}>{item}</option>)}</select></label><label>LAUNCH YEAR FROM<select value={draft.launch_year_start} onChange={(event) => setDraft({ ...draft, launch_year_start: event.target.value })}><option value="">Any year</option>{options?.launch_years.map((year) => <option key={year}>{year}</option>)}</select></label><label>LAUNCH YEAR TO<select value={draft.launch_year_end} onChange={(event) => setDraft({ ...draft, launch_year_end: event.target.value })}><option value="">Any year</option>{options?.launch_years.map((year) => <option key={year}>{year}</option>)}</select></label><div className="analysis-filter-actions"><button onClick={applyFilters}>APPLY FILTERS</button><button onClick={clearFilters}>CLEAR</button></div></section>
      <section className="analysis-overview"><div><span>OBJECTS WITH BOTH DATES</span><strong>{formatNumber(lifetime?.measured_objects ?? 0)}</strong></div><div><span>MEDIAN OBSERVED LIFETIME</span><strong>{lifetime?.median_lifetime_days == null ? "—" : `${formatNumber(Math.round(lifetime.median_lifetime_days))} d`}</strong></div><div><span>ORBIT POINTS SAMPLED</span><strong>{formatNumber(lifetime?.orbit_sample.length ?? 0)}</strong></div></section>
      <section className="analysis-section"><div className="analysis-heading"><div><span>COMPARE OBJECT CLASSES</span><h2>How does recorded lifetime vary by class?</h2></div><small>MEDIAN BAR / MEAN MARKER</small></div><p className="analysis-explainer">The bar is the median lifetime, so half of the included records lasted less and half lasted longer. The white marker is the mean, which can be pulled upward by a small number of long-lived objects. Each row shows its sample size.</p><div className="lifetime-bars">{lifetime?.by_object_type.map((item) => <div className="lifetime-row" key={item.object_type}><div className="lifetime-label"><strong>{item.object_type}</strong><span>{formatNumber(item.objects)} objects · median {formatNumber(Math.round(item.median_days))} d · mean {formatNumber(Math.round(item.mean_days))} d</span></div><div className="lifetime-track"><i style={{ width: `${Math.max(1.5, item.median_days / maxMedian * 100)}%`, background: COLORS[item.object_type] ?? "#9baab7" }}/><b style={{ left: `${Math.min(99, item.mean_days / maxMedian * 100)}%` }}/></div></div>)}</div></section>
      <section className="analysis-section"><div className="analysis-heading"><div><span>SIZE CLASS / RCS CATEGORY</span><h2>Does radar cross-section size align with lifetime?</h2></div><small>COARSE CATALOG LABEL</small></div><p className="analysis-explainer">SATCAT’s RCS size category is a broad radar-cross-section class, not a direct measurement of mass or physical diameter. Compare the sample counts before interpreting differences between medians.</p><LifetimeRows rows={lifetime?.by_rcs_size ?? []} max={maxMedian}/></section>
      <section className="analysis-section"><div className="analysis-heading"><div><span>ORBIT VALUES / OBSERVED LIFETIME</span><h2>How does perigee vary across decay lifetimes?</h2></div><small>2D SCATTER · HOVER FOR DETAILS</small></div><p className="analysis-explainer">Each point is one decayed object from a random sample of up to 500 records. Compare the closest cataloged orbital altitude with its launch-to-decay duration. Inclination and object class appear in the tooltip. Orbit fields are catalog snapshots, not necessarily measurements at launch or decay; this is an association, not a prediction.</p>{lifetime?.orbit_sample.length ? <OrbitScatter points={lifetime.orbit_sample}/> : <EmptyState title="No complete orbit measurements in this cohort"/>}</section>
    </>}

    {view === "mix" && <>
      <section className="analysis-takeaway"><span>OBJECTS / ORBITAL BANDS</span><p>A cross-section of recorded reentries: which tracked object classes appear, and at what broad catalog altitudes. It describes objects that came down, not debris still circling Earth.</p><small>Unknown classes stay in view; missing catalog matches are not silently dropped.</small></section>
      <section className="analysis-section"><div className="analysis-heading"><div><span>RECORDED REENTRIES / BY OBJECT TYPE</span><h2>Which catalog classes appear in the decay record?</h2></div><small>{country || "ALL ATTRIBUTIONS"}</small></div><p className="analysis-explainer">SATCAT is Space-Track’s Satellite Catalog, which labels tracked objects. Payload means mission hardware, rocket body means launch vehicle hardware, and debris means tracked fragments. Bars count reentries in each class; the lower chart compares decades.</p><CategoryBars rows={typeTotals} colorMap={COLORS}/><StackedEras rows={composition} dimension="object_type" colors={COLORS}/></section>
      <section className="analysis-section"><div className="analysis-heading"><div><span>ALTITUDE PROXY / BY DECAYED OBJECT</span><h2>At what catalog altitude bands were records classified?</h2></div><small>APPROXIMATE BANDS</small></div><p className="analysis-explainer">Each band uses the average of apogee (highest point) and perigee (lowest point) in the catalog. Near-GEO is only a rough height range; altitude alone does not confirm a geostationary orbit. These are reentered objects, not a map of current debris or collision risk.</p><CategoryBars rows={bandTotals} colorMap={BAND_COLORS}/><StackedEras rows={composition} dimension="altitude_band" colors={BAND_COLORS}/></section>
      <p className="analysis-method"><strong>CATALOG LIMIT</strong> SATCAT describes the cataloged objects and their current fields. These records do not show how much debris remains in orbit, object mass, or collision risk.</p>
    </>}

    {view === "coverage" && <>
      <section className="analysis-takeaway"><span>CATALOG SIGNAL / FIELD COVERAGE</span><p>Before reading the charts, check the signal: these bars show how many catalog entries include each field. SATCAT is Space-Track’s Satellite Catalog, our source list of tracked objects.</p><small>Missing values stay missing; no estimates are added.</small></section>
      <section className="analysis-section"><div className="analysis-heading"><div><span>SATCAT FIELD COMPLETENESS</span><h2>How much of the catalog has each field?</h2></div><small>{formatNumber(coverage?.fields[0]?.total ?? 0)} OBJECTS</small></div><p className="analysis-explainer">Each bar shows the share of catalog objects with a value for that field. The lifetime view needs launch and decay dates; orbit plots also need perigee, apogee, and inclination.</p>{coverage?.fields.length ? <div className="coverage-fields">{coverage.fields.map((field) => { const ratio = field.total ? field.available / field.total * 100 : 0; return <div className="coverage-row" key={field.name}><div><strong>{field.name}</strong><span>{formatNumber(field.available)} / {formatNumber(field.total)} records · {ratio.toFixed(1)}% available</span></div><div className="coverage-track"><i style={{ width: `${Math.max(0, Math.min(100, ratio))}%` }}/></div></div>; })}</div> : <EmptyState title="No coverage records are available" message="The endpoint will show these figures after SATCAT data has synced."/>}</section>
      <section className="analysis-section"><div className="analysis-heading"><div><span>PERIODIC CATALOG OBSERVATIONS</span><h2>How is the catalog changing over time?</h2></div><small>{coverage?.snapshots.length ? `${coverage.snapshots.length} SNAPSHOTS` : "NO SNAPSHOTS YET"}</small></div><p className="analysis-explainer">We save a catalog snapshot about once a week. The first point may use data already stored, dated to its last successful SATCAT sync; later points come from full successful feeds. History starts with the first saved snapshot.</p>{coverage?.snapshots.length ? <div className="analysis-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={coverage.snapshots} margin={{ top: 15, right: 20, left: 5, bottom: 8 }}><CartesianGrid stroke="#333" strokeDasharray="3 5"/><XAxis dataKey="captured_at" tickFormatter={(value: string) => value.slice(0, 10)} tick={{ fill: "#aaa", fontSize: 11 }} axisLine={{ stroke: "#666" }}/><YAxis tick={{ fill: "#aaa", fontSize: 11 }} width={64}/><Tooltip labelFormatter={(value) => formatDate(String(value))} formatter={(value, name, item) => name === "Catalog objects" ? [`${formatNumber(Number(value))} objects · ${item.payload.source === "database_baseline" ? "database baseline" : "full SATCAT feed"}`, "Snapshot"] : value} contentStyle={{ background: "#090909", border: "1px solid #555", color: "#fff" }}/><Line type="monotone" dataKey="record_count" name="Catalog objects" stroke="#79b9ff" strokeWidth={2} dot={{ r: 3 }}/><Brush dataKey="captured_at" height={22} stroke="#777" fill="#111" travellerWidth={8}/></LineChart></ResponsiveContainer></div> : <div className="coverage-empty"><strong>No snapshot history yet</strong><p>The baseline can be recorded from the current catalog the next time the sync runs. Weekly points follow successful full SATCAT feeds.</p></div>}<p className="coverage-sync">LAST SUCCESSFUL SATCAT SYNC <strong>{formatDate(coverage?.latest_catalog_sync)}</strong></p></section>
    </>}
    </div>
  </div>;
}

const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function aggregate(rows: Composition[], key: "object_type" | "altitude_band") {
  const totals = new Map<string, number>(); rows.forEach((row) => totals.set(row[key], (totals.get(row[key]) ?? 0) + row.count));
  return [...totals].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}

function CategoryBars({ rows, colorMap }: { rows: Array<{ name: string; count: number }>; colorMap: Record<string, string> }) {
  if (!rows.length) return <EmptyState title="No composition records for this selection"/>;
  return <div className="analysis-category-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={rows} margin={{ top: 10, right: 20, left: 4, bottom: 10 }}><CartesianGrid stroke="#333" strokeDasharray="3 5"/><XAxis dataKey="name" interval={0} tick={{ fill: "#ccc", fontSize: 11 }} axisLine={{ stroke: "#666" }} tickLine={{ stroke: "#666" }}/><YAxis tick={{ fill: "#aaa", fontSize: 11 }} axisLine={{ stroke: "#666" }} width={60}/><Tooltip contentStyle={{ background: "#090909", border: "1px solid #555", color: "#fff" }} formatter={(value) => formatNumber(Number(value))}/><Bar dataKey="count" name="Recorded events" radius={[3, 3, 0, 0]}>{rows.map((row) => <Cell key={row.name} fill={colorMap[row.name] ?? "#9baab7"}/>)}</Bar></BarChart></ResponsiveContainer></div>;
}

function StackedEras({ rows, dimension, colors }: { rows: Composition[]; dimension: "object_type" | "altitude_band"; colors: Record<string, string> }) {
  const { eras, categories } = useMemo(() => {
    const map = new Map<string, Record<string, string | number>>();
    rows.forEach((row) => {
      const era = row.year < 2000 ? "1999" : `${Math.floor(row.year / 10) * 10}s`;
      const category = row[dimension];
      const values: Record<string, string | number> = map.get(era) ?? { era };
      const current = values[category];
      values[category] = (typeof current === "number" ? current : 0) + row.count;
      map.set(era, values);
    });
    return { eras: [...map.values()], categories: [...new Set(rows.map((row) => row[dimension]))] };
  }, [dimension, rows]);
  if (!eras.length) return null;
  return <div className="analysis-era-mix"><span>DECADE TOTALS · HOVER TO INSPECT · LAST DECADE MAY BE PARTIAL</span><div><ResponsiveContainer width="100%" height="100%"><BarChart data={eras} margin={{ top: 10, right: 15, left: 0, bottom: 8 }}><CartesianGrid stroke="#333" strokeDasharray="3 5"/><XAxis dataKey="era" tick={{ fill: "#ccc", fontSize: 11 }}/><YAxis tick={{ fill: "#aaa", fontSize: 10 }} width={48}/><Tooltip contentStyle={{ background: "#090909", border: "1px solid #555", color: "#fff" }} formatter={(value) => formatNumber(Number(value))}/><Legend wrapperStyle={{ color: "#bbb", fontSize: 10 }}/>{categories.map((category) => <Bar key={category} dataKey={category} stackId="a" fill={colors[category] ?? "#999"}/>)}</BarChart></ResponsiveContainer></div></div>;
}

function LifetimeRows({ rows, max }: { rows: LifetimeCategory[]; max: number }) {
  if (!rows.length) return <EmptyState title="No RCS size categories in this cohort"/>;
  return <div className="lifetime-bars">{rows.map((item) => <div className="lifetime-row" key={item.category}><div className="lifetime-label"><strong>{item.category}</strong><span>{formatNumber(item.objects)} objects · median {formatNumber(Math.round(item.median_days))} d · mean {formatNumber(Math.round(item.mean_days))} d</span></div><div className="lifetime-track"><i style={{ width: `${Math.max(1.5, Math.min(100, item.median_days / max * 100))}%`, background: "#a58cff" }}/><b style={{ left: `${Math.max(0, Math.min(100, item.mean_days / max * 100))}%` }}/></div></div>)}</div>;
}

function Rank({ title, data, note }: { title: string; data: CountryCount[]; note: string }) {
  const max = Math.max(...data.map((item) => item.count), 1);
  return <article className="analysis-rank"><h3>{title}</h3><ol>{data.slice(0, 8).map((row, index) => <li key={row.country}><span>{String(index + 1).padStart(2, "0")}</span><div><strong>{row.country}</strong><i><b style={{ width: `${row.count / max * 100}%` }}/></i></div><em>{formatNumber(row.count)}</em></li>)}</ol><p>{note}</p></article>;
}

const SPACE_TRACK_COUNTRY_ALIASES: Record<string, string> = {
  PRC: "CN", CHN: "CN", RUS: "RU", UK: "GB", KOR: "KR", IRAN: "IR", TUR: "TR", UAE: "AE",
  GER: "DE", DEU: "DE", AUS: "AU", USA: "US", JPN: "JP",
};

function countryNumericCode(sourceCode: string) {
  const normalized = sourceCode.trim().toUpperCase();
  const code = SPACE_TRACK_COUNTRY_ALIASES[normalized] ?? normalized;
  const numeric = code.length === 2
    ? isoCountries.alpha2ToNumeric(code)
    : code.length === 3
      ? isoCountries.alpha3ToNumeric(code)
      : undefined;
  return numeric?.padStart(3, "0");
}

function CountryMap({ data, selected, onSelect }: { data: CountryCount[]; selected: string; onSelect: (country: string) => void }) {
  const valuesByMapCode = new Map<string, CountryCount[]>();
  const unmapped = data.filter((item) => !countryNumericCode(item.country));
  data.forEach((item) => {
    const numeric = countryNumericCode(item.country);
    if (numeric) valuesByMapCode.set(numeric, [...(valuesByMapCode.get(numeric) ?? []), item].sort((a, b) => b.count - a.count));
  });
  const max = Math.max(...[...valuesByMapCode.values()].map((items) => items.reduce((total, item) => total + item.count, 0)), 1);
  const mappedRecords = [...valuesByMapCode.values()].flat().reduce((total, item) => total + item.count, 0);
  const selectedMapCode = selected ? countryNumericCode(selected) : undefined;
  const [hovered, setHovered] = useState<{ name: string; items: CountryCount[] } | null>(null);
  function shade(total: number) {
    const ratio = Math.sqrt(total / max);
    if (ratio < 0.33) return "#555";
    if (ratio < 0.66) return "#999";
    return "#f0f0f0";
  }
  return <div className="country-map-layout">
    <div><div className="country-map"><ComposableMap projection="geoEqualEarth" projectionConfig={{ scale: 147 }} aria-label="World map of decay records by mapped country attribution">
      <Geographies geography={WORLD_GEOGRAPHIES}>
        {({ geographies }) => geographies.map((geo) => {
          const mapCode = String(geo.id).padStart(3, "0");
          const items = valuesByMapCode.get(mapCode) ?? [];
          const count = items.reduce((total, item) => total + item.count, 0);
          const isSelected = Boolean(selectedMapCode && selectedMapCode === mapCode);
          const name = String(geo.properties?.name ?? "Unidentified geography");
          const isHovered = hovered?.name === name;
          return <Geography key={geo.rsmKey} geography={geo} tabIndex={items.length ? 0 : -1} role={items.length ? "button" : undefined} aria-label={`${name}: ${formatNumber(count)} decay records${items.length ? ", select to filter" : ""}`} onMouseEnter={() => setHovered({ name, items })} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered({ name, items })} onBlur={() => setHovered(null)} onClick={() => { if (items.length) onSelect(items[0].country === selected ? "" : items[0].country); }} onKeyDown={(event) => { if (items.length && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onSelect(items[0].country === selected ? "" : items[0].country); } }} style={{ fill: isSelected || (isHovered && count) ? "#fff" : count ? shade(count) : "#141414", stroke: isSelected || isHovered ? "#fff" : "#686868", strokeWidth: isSelected || isHovered ? 1.15 : 0.45, outline: "none", transition: "fill 160ms ease, stroke 160ms ease" }}/>
        })}
      </Geographies>
    </ComposableMap></div><div className="country-map-legend"><span>FEWER RECORDS</span><i/><b/><em/><strong>MORE RECORDS</strong><span className="country-map-count">{formatNumber(mappedRecords)} records across {valuesByMapCode.size} mapped countries</span></div>{!mappedRecords && <p className="country-map-empty">No decay country attributions could be mapped. Unmapped source codes are listed alongside the map.</p>}</div>
    <aside className="country-map-aside"><strong>{hovered?.name ?? (selected || "COUNTRY DETAILS")}</strong><span>{hovered?.items.length ? hovered.items.map((item) => `${item.country}: ${formatNumber(item.count)}`).join(" · ") : hovered ? "No mapped attribution records" : "Hover a country to inspect its source code and event count."}</span>{selected && <button onClick={() => onSelect("")}>CLEAR COUNTRY FILTER</button>}{unmapped.length > 0 && <div className="unmapped-countries"><b>NON-GEOGRAPHIC / UNMAPPED CODES</b><p>{unmapped.slice(0, 10).map((item) => `${item.country} ${formatNumber(item.count)}`).join(" · ")}</p></div>}</aside>
  </div>;
}

function OrbitScatter({ points }: { points: OrbitPoint[] }) {
  const groups = [...new Set(points.map((point) => point.object_type ?? "UNKNOWN"))];
  return <><div className="analysis-chart"><ResponsiveContainer width="100%" height="100%"><ScatterChart margin={{ top: 15, right: 24, bottom: 25, left: 12 }}><CartesianGrid stroke="#333" strokeDasharray="3 5"/><XAxis type="number" dataKey="perigee_km" name="Perigee altitude (km)" tick={{ fill: "#aaa", fontSize: 11 }} label={{ value: "Perigee altitude (km)", position: "insideBottom", offset: -13, fill: "#bbb", fontSize: 12 }}/><YAxis type="number" dataKey="lifetime_days" name="Recorded lifetime (days)" tick={{ fill: "#aaa", fontSize: 11 }} width={78} label={{ value: "Recorded lifetime (days)", angle: -90, position: "insideLeft", fill: "#bbb", fontSize: 12 }}/><Tooltip cursor={{ strokeDasharray: "4 4", stroke: "#777" }} content={<OrbitTooltip/>}/>{groups.map((group) => <Scatter key={group} name={group} data={points.filter((point) => (point.object_type ?? "UNKNOWN") === group)} fill={COLORS[group] ?? "#9baab7"} fillOpacity={0.68}/>)}</ScatterChart></ResponsiveContainer></div><div className="analysis-legend">{groups.map((group) => <span key={group}><i style={{ background: COLORS[group] ?? "#9baab7" }}/>{group}</span>)}</div></>;
}
function OrbitTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: OrbitPoint }> }) {
  if (!active || !payload?.length) return null; const p = payload[0].payload;
  return <div className="analysis-tooltip"><strong>{p.object_name || `NORAD ${p.norad_cat_id}`}</strong><span>{p.object_type ?? "Unknown class"}</span><span>Perigee: {formatNumber(Math.round(p.perigee_km))} km</span><span>Inclination: {p.inclination_deg.toFixed(1)}°</span><span>Lifetime: {formatNumber(p.lifetime_days)} days</span></div>;
}
