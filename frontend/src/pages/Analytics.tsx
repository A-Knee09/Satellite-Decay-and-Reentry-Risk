import { useCallback, useEffect, useState } from "react";
import { apiGet, formatNumber, type CountryCount, type YearCount } from "../api";
import BarChart from "../components/BarChart";
import { EmptyState, ErrorState, LoadingState } from "../components/States";

type AnalyticsData = { launches: YearCount[]; decays: YearCount[]; countries: CountryCount[]; catalogCountries: CountryCount[] };

export default function Analytics() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const [launches, decays, countries, catalogCountries] = await Promise.all([
        apiGet<YearCount[]>("/analytics/satellites/by-launch-year?start_year=1999&end_year=2100", signal),
        apiGet<YearCount[]>("/analytics/decays/by-year?start_year=1999&end_year=2100", signal),
        apiGet<CountryCount[]>("/analytics/decays/by-country?limit=12", signal),
        apiGet<CountryCount[]>("/analytics/satellites/by-country?limit=12", signal),
      ]);
      setData({ launches, decays, countries, catalogCountries });
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "Unexpected API error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (loading && !data) return <LoadingState message="Loading analytics from the API…" />;
  if (error && !data) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!data) return null;
  const noData = !data.launches.length && !data.decays.length && !data.countries.length && !data.catalogCountries.length;

  return <>
    <section className="page-title-row"><div><div className="eyebrow"><span className="eyebrow-line" /> DATA EXPLORATION</div><h1>Analysis</h1><p className="lead">Compare recorded activity across time and catalog attribution.</p></div><button className="button button-light refresh-button" onClick={() => void load()}>↻ Refresh data</button></section>
    {error && <div className="inline-warning" role="status">Refresh failed: {error}. Showing the last successful response.</div>}
    {noData ? <section className="panel"><EmptyState title="No analysis data available" /></section> : <>
      <section className="analytics-grid"><article className="panel chart-panel"><div className="panel-heading"><div><span className="panel-kicker">TEMPORAL PATTERN</span><h2>Catalog objects by launch year</h2></div></div>{data.launches.length ? <BarChart data={data.launches} label="Catalog objects by launch year" /> : <EmptyState />}</article><article className="panel chart-panel"><div className="panel-heading"><div><span className="panel-kicker">TEMPORAL PATTERN</span><h2>Decay events by year</h2></div></div>{data.decays.length ? <BarChart data={data.decays} label="Decay events by year" tone="orange" /> : <EmptyState />}</article></section>
      <section className="analytics-grid country-analytics"><CountryRank title="Decay records by country" data={data.countries} note="Country follows Space-Track catalog attribution." /><CountryRank title="Catalog objects by country" data={data.catalogCountries} note="Counts catalog objects; a launch may produce multiple objects." /></section>
    </>}
    <p className="method-note"><strong>Interpretation:</strong> Catalog object counts are not distinct launch counts. Decay counts show objects exiting orbit; they do not measure the number of objects remaining in orbit.</p>
  </>;
}

function CountryRank({ title, data, note }: { title: string; data: CountryCount[]; note: string }) {
  const max = Math.max(...data.map((item) => item.count), 0);
  return <article className="panel rank-panel"><div className="panel-heading"><div><span className="panel-kicker">COUNTRY BREAKDOWN</span><h2>{title}</h2></div></div>{data.length === 0 ? <EmptyState /> : <ol className="rank-list">{data.map((item, index) => <li key={item.country}><span className="rank-number">{String(index + 1).padStart(2, "0")}</span><div className="rank-main"><div><strong>{item.country}</strong><span>{formatNumber(item.count)}</span></div><div className="rank-track"><i style={{ width: `${max ? (item.count / max) * 100 : 0}%` }} /></div></div></li>)}</ol>}<p className="chart-footnote">{note}</p></article>;
}
