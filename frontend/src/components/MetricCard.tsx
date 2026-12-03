export default function MetricCard({ label, value, note, accent }: { label: string; value: string; note: string; accent: "blue" | "orange" | "green" }) {
  return <article className={`metric-card accent-${accent}`}><div className="metric-top"><span>{label}</span><i /></div><strong>{value}</strong><small>{note}</small></article>;
}
