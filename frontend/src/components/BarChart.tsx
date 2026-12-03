import { formatNumber, type YearCount } from "../api";

export default function BarChart({ data, label, tone = "blue" }: { data: YearCount[]; label: string; tone?: "blue" | "orange" }) {
  const visible = data.slice(-18);
  const max = Math.max(...visible.map((item) => item.count), 0);
  if (visible.length === 0) return <div className="chart-empty">No records are available for this period.</div>;
  return (
    <div className="bar-chart" role="img" aria-label={`${label}, showing ${visible.length} annual values`}>
      <div className="chart-bars">
        {visible.map((item) => {
          const height = max === 0 ? 0 : Math.max(3, (item.count / max) * 100);
          return <div className="bar-column" key={item.year} title={`${item.year}: ${formatNumber(item.count)}`}>
            <span className={`bar-value ${item.count === max && max > 0 ? "visible" : ""}`}>{formatNumber(item.count)}</span>
            <div className="bar-track"><span className={`bar-fill ${tone}`} style={{ height: `${height}%` }} /></div>
            <span className="bar-year">{item.year}</span>
          </div>;
        })}
      </div>
    </div>
  );
}
