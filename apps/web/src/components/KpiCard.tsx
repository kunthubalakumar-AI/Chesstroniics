export function KpiCard({
  label,
  value,
  deltaPct,
}: {
  label: string;
  value: string;
  deltaPct?: number;
}) {
  return (
    <div className="kpi-card">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {deltaPct !== undefined && (
        <div className={`kpi-delta ${deltaPct >= 0 ? "up" : "down"}`}>
          {deltaPct >= 0 ? "▲" : "▼"} {Math.abs(deltaPct).toFixed(1)}% vs prior period
        </div>
      )}
    </div>
  );
}
