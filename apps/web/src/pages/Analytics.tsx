import { useApi } from "../lib/useApi";
import { KpiCard } from "../components/KpiCard";
import { DataTable } from "../components/DataTable";
import { formatCurrency, formatDate } from "../lib/format";

interface FranchiseRow { id: string; name: string; revenue: string; royalty_contribution: string; active_students: string }
interface StudentAnalytics { active_students: string; new_students: string; churned_students: string; retention_rate: string }
interface PlayerAnalytics { active_players: string; new_players: string; repeat_players: string }
interface TournamentRow { id: string; name: string; event_date: string; registrations: string; unique_players: string; revenue: string }

export function Analytics() {
  const { data: franchises } = useApi<{ data: FranchiseRow[] }>("/analytics/franchises");
  const { data: students } = useApi<{ data: StudentAnalytics }>("/analytics/students");
  const { data: players } = useApi<{ data: PlayerAnalytics }>("/analytics/players");
  const { data: tournaments } = useApi<{ data: TournamentRow[] }>("/analytics/tournaments");

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Analytics</h2>

      <div className="kpi-grid">
        <KpiCard label="Student Retention" value={students ? `${students.data.retention_rate}%` : "—"} />
        <KpiCard label="Student Churn" value={students?.data.churned_students ?? "—"} />
        <KpiCard label="Active Players" value={players?.data.active_players ?? "—"} />
        <KpiCard label="Repeat Players" value={players?.data.repeat_players ?? "—"} />
      </div>

      <div className="section-title">Franchise Ranking</div>
      <DataTable
        rows={(franchises?.data ?? []).map((f, i) => ({ ...f, rank: i + 1 }))}
        emptyLabel="No franchise data yet."
        columns={[
          { key: "rank", header: "#", render: (r) => r.rank },
          { key: "name", header: "Franchise", render: (r) => r.name },
          { key: "revenue", header: "Revenue", render: (r) => formatCurrency(r.revenue) },
          { key: "royalty", header: "Royalty Contribution", render: (r) => formatCurrency(r.royalty_contribution) },
          { key: "students", header: "Active Students", render: (r) => r.active_students },
        ]}
      />

      <div className="section-title">Tournament Participation</div>
      <DataTable
        rows={tournaments?.data ?? []}
        emptyLabel="No tournaments recorded."
        columns={[
          { key: "name", header: "Tournament", render: (r) => r.name },
          { key: "date", header: "Date", render: (r) => formatDate(r.event_date) },
          { key: "registrations", header: "Registrations", render: (r) => r.registrations },
          { key: "unique", header: "Unique Players", render: (r) => r.unique_players },
          { key: "revenue", header: "Revenue", render: (r) => formatCurrency(r.revenue) },
        ]}
      />
    </div>
  );
}
