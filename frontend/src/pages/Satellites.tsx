import { FormEvent, useCallback, useEffect, useState } from "react";
import { apiGet, formatDate, formatNumber, type Page, type Satellite } from "../api";
import { EmptyState, ErrorState, LoadingState } from "../components/States";

const PAGE_SIZE = 50;

export default function Satellites() {
  const [rows, setRows] = useState<Page<Satellite> | null>(null);
  const [countryInput, setCountryInput] = useState("");
  const [typeInput, setTypeInput] = useState("");
  const [filters, setFilters] = useState({ country: "", object_type: "" });
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (filters.country) params.set("country", filters.country);
    if (filters.object_type) params.set("object_type", filters.object_type);
    try {
      setRows(await apiGet<Page<Satellite>>(`/satellites?${params}`, signal));
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "Unexpected API error");
    } finally {
      setLoading(false);
    }
  }, [filters, offset]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    setOffset(0);
    setFilters({ country: countryInput.trim(), object_type: typeInput.trim() });
  }

  return <>
    <section className="page-title-row"><div><div className="eyebrow"><span className="eyebrow-line" /> OBJECT DIRECTORY</div><h1>Satellite catalog</h1><p className="lead">Browse the catalog records currently stored in your database.</p></div>{rows && <div className="result-total"><strong>{formatNumber(rows.total)}</strong><span>records</span></div>}</section>
    <section className="panel explorer-panel">
      <form className="filter-form" onSubmit={applyFilters}>
        <label>Country<input value={countryInput} onChange={(event) => setCountryInput(event.target.value)} placeholder="e.g. US" /></label>
        <label>Object type<input value={typeInput} onChange={(event) => setTypeInput(event.target.value)} placeholder="e.g. PAYLOAD" /></label>
        <button className="button button-primary" type="submit">Apply filters <span>→</span></button>
      </form>
      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {loading && !rows ? <LoadingState /> : rows && rows.items.length === 0 ? <EmptyState /> : rows && <>
        <div className="table-scroll"><table><thead><tr><th>OBJECT</th><th>NORAD ID</th><th>TYPE</th><th>COUNTRY</th><th>LAUNCH</th><th>ORBIT ALTITUDE</th><th>DECAY</th></tr></thead><tbody>
          {rows.items.map((item) => <tr key={item.norad_cat_id}><td><strong className="object-name">{item.object_name || "Unknown object"}</strong><small className="sub-cell">{item.international_designator || "No designator"}</small></td><td className="mono">{item.norad_cat_id}</td><td><span className="type-pill">{item.object_type || "Unknown"}</span></td><td>{item.country || "Unknown"}</td><td>{formatDate(item.launch_date)}</td><td>{item.apogee_km == null || item.perigee_km == null ? "—" : `${formatNumber(item.perigee_km)}–${formatNumber(item.apogee_km)} km`}</td><td>{formatDate(item.decay_date)}</td></tr>)}
        </tbody></table></div>
        <div className="pagination"><span>Showing {rows.total === 0 ? 0 : offset + 1}–{Math.min(offset + rows.items.length, rows.total)} of {formatNumber(rows.total)}</span><div><button className="button button-light" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Previous</button><button className="button button-light" disabled={offset + PAGE_SIZE >= rows.total || loading} onClick={() => setOffset(offset + PAGE_SIZE)}>Next</button></div></div>
      </>}
    </section>
  </>;
}
