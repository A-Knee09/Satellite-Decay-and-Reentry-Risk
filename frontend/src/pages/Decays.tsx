import { FormEvent, useCallback, useEffect, useState } from "react";
import { apiGet, formatDate, formatNumber, type DecayEvent, type Page } from "../api";
import { EmptyState, ErrorState, LoadingState } from "../components/States";

const PAGE_SIZE = 50;

export default function Decays() {
  const [rows, setRows] = useState<Page<DecayEvent> | null>(null);
  const [countryInput, setCountryInput] = useState("");
  const [country, setCountry] = useState("");
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (country) params.set("country", country);
    try {
      setRows(await apiGet<Page<DecayEvent>>(`/decays?${params}`, signal));
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "Unexpected API error");
    } finally {
      setLoading(false);
    }
  }, [country, offset]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function applyFilter(event: FormEvent) {
    event.preventDefault();
    setOffset(0);
    setCountry(countryInput.trim());
  }

  return <>
    <section className="page-title-row"><div><div className="eyebrow"><span className="eyebrow-line" /> REENTRY RECORDS</div><h1>Decay events</h1><p className="lead">Recorded objects that have left orbit, ordered by decay time.</p></div>{rows && <div className="result-total"><strong>{formatNumber(rows.total)}</strong><span>events</span></div>}</section>
    <section className="panel explorer-panel">
      <form className="filter-form compact" onSubmit={applyFilter}><label>Country<input value={countryInput} onChange={(event) => setCountryInput(event.target.value)} placeholder="Filter by catalog country" /></label><button className="button button-primary" type="submit">Apply filter <span>→</span></button></form>
      {error && <ErrorState message={error} onRetry={() => void load()} />}
      {loading && !rows ? <LoadingState /> : rows && rows.items.length === 0 ? <EmptyState title="No decay events found" /> : rows && <>
        <div className="table-scroll"><table><thead><tr><th>OBJECT</th><th>NORAD ID</th><th>COUNTRY</th><th>DECAY TIME (UTC)</th><th>SOURCE</th></tr></thead><tbody>{rows.items.map((item) => <tr key={item.norad_cat_id}><td><strong className="object-name">{item.object_name || "Unknown object"}</strong></td><td className="mono">{item.norad_cat_id}</td><td>{item.country || "Unknown"}</td><td>{formatDate(item.decay_epoch)}</td><td>{item.source || "—"}</td></tr>)}</tbody></table></div>
        <div className="pagination"><span>Showing {offset + 1}–{Math.min(offset + rows.items.length, rows.total)} of {formatNumber(rows.total)}</span><div><button className="button button-light" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Previous</button><button className="button button-light" disabled={offset + PAGE_SIZE >= rows.total || loading} onClick={() => setOffset(offset + PAGE_SIZE)}>Next</button></div></div>
      </>}
    </section>
  </>;
}
