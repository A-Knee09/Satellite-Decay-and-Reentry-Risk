import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiGet, formatNumber, type CountryCount, type DecayEvent, type Page, type YearCount } from "../api";

const PAGE_SIZE = 10;
type Filters = { country: string; start: string; end: string };
type ReentryYear = { year: string; count: number };
const EMPTY_FILTERS: Filters = { country: "", start: "", end: "" };

function startOfUtcDay(value: string) {
  return new Date(`${value}T00:00:00.000Z`).toISOString();
}

function dayAfterUtc(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString();
}

function formatUtcDateTime(value: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value)) + " UTC";
}

export default function Decays() {
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [countries, setCountries] = useState<CountryCount[]>([]);
  const [events, setEvents] = useState<Page<DecayEvent> | null>(null);
  const [annualCounts, setAnnualCounts] = useState<ReentryYear[]>([]);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const filterKey = useMemo(() => `${filters.country}|${filters.start}|${filters.end}`, [filters]);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    const eventParams = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    const chartParams = new URLSearchParams({ start_year: "1900", end_year: "2100" });
    if (filters.country) {
      eventParams.set("country", filters.country);
      chartParams.set("country", filters.country);
    }
    if (filters.start) eventParams.set("start", startOfUtcDay(filters.start));
    if (filters.end) eventParams.set("end", dayAfterUtc(filters.end));
    if (filters.start) chartParams.set("start", startOfUtcDay(filters.start));
    if (filters.end) chartParams.set("end", dayAfterUtc(filters.end));

    try {
      const [page, yearly] = await Promise.all([
        apiGet<Page<DecayEvent>>(`/decays?${eventParams}`, signal),
        apiGet<YearCount[]>(`/analytics/decays/by-year?${chartParams}`, signal),
      ]);
      const firstAvailable = yearly.length ? Math.min(...yearly.map((item) => item.year)) : null;
      const lastAvailable = yearly.length ? Math.max(...yearly.map((item) => item.year)) : null;
      const firstYear = filters.start ? Number(filters.start.slice(0, 4)) : firstAvailable;
      const lastYear = filters.end ? Number(filters.end.slice(0, 4)) : lastAvailable;
      const byYear = new Map(yearly.map((item) => [item.year, item.count]));
      const series: ReentryYear[] = [];
      if (firstYear !== null && lastYear !== null && firstYear <= lastYear) {
        for (let year = firstYear; year <= lastYear; year += 1) {
          series.push({ year: String(year), count: byYear.get(year) ?? 0 });
        }
      }
      setEvents(page);
      setAnnualCounts(series);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "Could not load reentry data.");
    } finally {
      setLoading(false);
    }
  }, [filters, offset]);

  useEffect(() => {
    const controller = new AbortController();
    void apiGet<CountryCount[]>("/analytics/decays/by-country?limit=250", controller.signal)
      .then(setCountries)
      .catch((cause: unknown) => {
        if (!(cause instanceof DOMException && cause.name === "AbortError")) {
          setError(cause instanceof Error ? cause.message : "Could not load country options.");
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    if (draft.start && draft.end && draft.start > draft.end) {
      setError("The start date must be on or before the end date.");
      return;
    }
    setError("");
    setOffset(0);
    setFilters(draft);
  }

  function updateDraft(key: keyof Filters, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  const peakYear = annualCounts.reduce<ReentryYear | null>(
    (peak, item) => item.count > 0 && (!peak || item.count > peak.count) ? item : peak,
    null,
  );
  const yearSpan = annualCounts.length
    ? `${annualCounts[0].year}–${annualCounts[annualCounts.length - 1].year}`
    : "—";

  return <div className="reentries-page">
    <header className="reentries-intro">
      <div className="reentries-eyebrow"><span /> ORBITAL EVENTS / DECAY FEED</div>
      <h1>Reentries</h1>
      <p>Explore cataloged objects that have left orbit and when their reentries were recorded.</p>
    </header>

    <section className="reentries-summary" aria-label="Filtered reentry summary">
      <div><span>EVENTS IN VIEW</span><strong>{events ? formatNumber(events.total) : "—"}</strong></div>
      <div><span>YEARS COVERED</span><strong>{yearSpan}</strong></div>
      <div><span>BUSIEST YEAR</span><strong>{peakYear ? peakYear.year : "—"}</strong></div>
      <small>Reentry records describe objects leaving orbit; they do not count debris still in space.</small>
    </section>

    <form className="reentries-filters" onSubmit={applyFilters}>
      <label>COUNTRY ATTRIBUTION<select value={draft.country} onChange={(event) => updateDraft("country", event.target.value)}>
        <option value="">All countries</option>
        {countries.map((item) => <option key={item.country} value={item.country}>{item.country}</option>)}
      </select></label>
      <label>FROM DATE<input type="date" value={draft.start} onChange={(event) => updateDraft("start", event.target.value)} /></label>
      <label>TO DATE<input type="date" value={draft.end} onChange={(event) => updateDraft("end", event.target.value)} /></label>
      <div className="reentries-filter-actions"><button className="reentries-apply" type="submit">APPLY FILTERS <span>→</span></button><button className="reentries-clear" type="button" onClick={() => { setDraft(EMPTY_FILTERS); setFilters(EMPTY_FILTERS); setOffset(0); }}>CLEAR</button></div>
    </form>

    {error && <div className="reentries-error" role="alert">{error}<button type="button" onClick={() => void load()}>RETRY</button></div>}

    <section className="reentries-trend" key={filterKey} aria-label="Annual recorded reentries">
      <div className="reentries-section-heading"><div><span>RECORDED EVENTS BY YEAR</span><h2>Reentry timeline</h2></div><small>{peakYear ? `${formatNumber(peakYear.count)} EVENTS · ${peakYear.year} PEAK` : "ANNUAL COUNTS"}</small></div>
      {loading && !events ? <div className="reentries-chart-state">LOADING EVENT HISTORY…</div> : annualCounts.some((item) => item.count > 0) ? <div className="reentries-chart">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={annualCounts} margin={{ top: 14, right: 12, bottom: 4, left: 0 }}>
            <defs><linearGradient id="reentryArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#74baff" stopOpacity={0.38} /><stop offset="92%" stopColor="#74baff" stopOpacity={0.015} /></linearGradient></defs>
            <CartesianGrid stroke="#242424" strokeDasharray="2 7" vertical={false} />
            <XAxis dataKey="year" tick={{ fill: "#999", fontSize: 11, fontFamily: "JetBrains Mono" }} axisLine={{ stroke: "#555" }} tickLine={false} minTickGap={32} />
            <YAxis allowDecimals={false} width={44} tick={{ fill: "#999", fontSize: 11, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={{ background: "#080808", border: "1px solid #555", borderRadius: 0, color: "#fff", fontFamily: "JetBrains Mono", fontSize: 12 }} labelStyle={{ color: "#aaa" }} itemStyle={{ color: "#9bcfff" }} cursor={{ stroke: "#777", strokeDasharray: "3 5" }} />
            <Area type="monotone" dataKey="count" name="Recorded reentries" stroke="#82c2ff" strokeWidth={2} fill="url(#reentryArea)" activeDot={{ r: 5, fill: "#fff", stroke: "#82c2ff", strokeWidth: 2 }} isAnimationActive animationDuration={1500} animationEasing="ease-out" />
          </AreaChart>
        </ResponsiveContainer>
      </div> : <div className="reentries-chart-state">No recorded events match this time range.</div>}
    </section>

    <section className="reentries-records">
      <div className="reentries-section-heading"><div><span>SPACE-TRACK DECAY RECORDS</span><h2>Event log</h2></div><small>{events ? `${formatNumber(events.total)} MATCHING EVENTS` : "LOADING"}</small></div>
      {loading && !events ? <div className="reentries-table-state">CONNECTING TO EVENT RECORDS…</div> : events && events.items.length === 0 ? <div className="reentries-table-state">No reentry records match these filters.</div> : events && <>
        <div className="reentries-table-scroll"><table className="reentries-table"><thead><tr><th>OBJECT</th><th>NORAD ID</th><th>COUNTRY</th><th>REENTRY TIME</th><th>RECORD SOURCE</th></tr></thead><tbody>
          {events.items.map((item) => <tr key={item.norad_cat_id}>
            <td><strong>{item.object_name || "Unknown object"}</strong><small>RECORDED DECAY EVENT</small></td>
            <td>{item.norad_cat_id}</td><td>{item.country || "—"}</td><td>{formatUtcDateTime(item.decay_epoch)}</td><td>{item.source || "—"}</td>
          </tr>)}
        </tbody></table></div>
        <div className="reentries-pagination"><span>SHOWING {offset + 1}–{Math.min(offset + events.items.length, events.total)} OF {formatNumber(events.total)}</span><div>
          <button disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>← PREVIOUS</button>
          <button disabled={offset + PAGE_SIZE >= events.total || loading} onClick={() => setOffset(offset + PAGE_SIZE)}>NEXT →</button>
        </div></div>
      </>}
    </section>

    <footer className="reentries-note">DATA: SPACE-TRACK DECAY FEED <span>·</span> COUNTRY IS CATALOG ATTRIBUTION</footer>
  </div>;
}
