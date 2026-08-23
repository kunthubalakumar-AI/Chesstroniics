import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useApi } from "../../lib/useApi";
import { KpiCard } from "../../components/KpiCard";
import { formatCurrency, titleCase } from "../../lib/format";

interface DaySummaryRow { bucket: string; gross: string; net: string; refunds: string; discounts: string; transaction_count: string }
interface CategorySummaryRow { bucket: string; net: string }
interface FranchiseRow { id: string; name: string; revenue: string; royalty_contribution: string; active_students: string }
interface FinancialAnalytics {
  revenueTrend: { month: string; gross_revenue: string; net_revenue: string }[];
  royaltyTrend: { month: string; royalty: string; franchise_earnings: string }[];
}
interface StudentAnalytics { active_students: string; new_students: string; churned_students: string; retention_rate: string }
interface PlayerAnalytics { active_players: string; new_players: string; repeat_players: string }
interface TournamentRow { registrations: string }
interface SettlementRow { status: string; net_settlement: string }
interface PaymentRow { status: string }

const yearStart = new Date(new Date().getFullYear(), 0, 1).toISOString().slice(0, 10);
const today = new Date().toISOString().slice(0, 10);
const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);

export function ExecutiveDashboard() {
  const { data: daily } = useApi<{ data: DaySummaryRow[] }>(`/revenue/summary?groupBy=day&from=${yearStart}&to=${today}`);
  const { data: byCategory } = useApi<{ data: CategorySummaryRow[] }>(`/revenue/summary?groupBy=category&from=${yearStart}&to=${today}`);
  const { data: franchises } = useApi<{ data: FranchiseRow[] }>("/analytics/franchises");
  const { data: financial } = useApi<FinancialAnalytics>("/analytics/financial");
  const { data: students } = useApi<{ data: StudentAnalytics }>("/analytics/students");
  const { data: players } = useApi<{ data: PlayerAnalytics }>("/analytics/players");
  const { data: tournaments } = useApi<{ data: TournamentRow[] }>("/analytics/tournaments");
  const { data: settlements } = useApi<{ data: SettlementRow[] }>("/settlements?pageSize=200");
  const { data: payments } = useApi<{ data: PaymentRow[] }>("/payments");

  const kpis = useMemo(() => {
    const rows = daily?.data ?? [];
    const revenueToday = rows.filter((r) => r.bucket.slice(0, 10) === today).reduce((s, r) => s + Number(r.net), 0);
    const revenueMonth = rows.filter((r) => r.bucket >= monthStart).reduce((s, r) => s + Number(r.net), 0);
    const revenueYtd = rows.reduce((s, r) => s + Number(r.net), 0);

    const pendingSettlement = (settlements?.data ?? [])
      .filter((s) => !["PAID", "CANCELLED", "REJECTED"].includes(s.status))
      .reduce((s, r) => s + Number(r.net_settlement), 0);

    const royaltyYtd = (financial?.royaltyTrend ?? []).reduce((s, r) => s + Number(r.royalty), 0);
    const franchiseEarningsYtd = (financial?.royaltyTrend ?? []).reduce((s, r) => s + Number(r.franchise_earnings), 0);

    const paymentsProcessing = (payments?.data ?? []).filter((p) => ["INITIATED", "PROCESSING"].includes(p.status)).length;
    const paymentsFailed = (payments?.data ?? []).filter((p) => p.status === "FAILED").length;

    const tournamentRegistrations = (tournaments?.data ?? []).reduce((s, t) => s + Number(t.registrations), 0);

    return {
      revenueToday,
      revenueMonth,
      revenueYtd,
      pendingSettlement,
      royaltyYtd,
      franchiseEarningsYtd,
      paymentsProcessing,
      paymentsFailed,
      tournamentRegistrations,
    };
  }, [daily, settlements, financial, payments, tournaments]);

  return (
    <div>
      <div className="section-title" style={{ marginTop: 0 }}>Financial Overview</div>
      <div className="kpi-grid">
        <KpiCard label="Revenue Today" value={formatCurrency(kpis.revenueToday)} />
        <KpiCard label="Revenue This Month" value={formatCurrency(kpis.revenueMonth)} />
        <KpiCard label="Revenue YTD" value={formatCurrency(kpis.revenueYtd)} />
        <KpiCard label="Pending Settlement" value={formatCurrency(kpis.pendingSettlement)} />
        <KpiCard label="Net Franchise Earnings (YTD)" value={formatCurrency(kpis.franchiseEarningsYtd)} />
        <KpiCard label="Chesstronics Royalty (YTD)" value={formatCurrency(kpis.royaltyYtd)} />
        <KpiCard label="Payments Processing" value={String(kpis.paymentsProcessing)} />
        <KpiCard label="Failed Payments" value={String(kpis.paymentsFailed)} />
      </div>

      <div className="section-title">Operational Overview</div>
      <div className="kpi-grid">
        <KpiCard label="Active Students" value={students?.data.active_students ?? "—"} />
        <KpiCard label="New Students (30d)" value={students?.data.new_students ?? "—"} />
        <KpiCard label="Student Retention" value={students ? `${students.data.retention_rate}%` : "—"} />
        <KpiCard label="Active Players" value={players?.data.active_players ?? "—"} />
        <KpiCard label="Tournament Registrations" value={String(kpis.tournamentRegistrations)} />
        <KpiCard label="Repeat Players" value={players?.data.repeat_players ?? "—"} />
      </div>

      <div className="two-col">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Monthly Revenue Trend</h3>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={financial?.revenueTrend ?? []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eef0f3" />
              <XAxis dataKey="month" tickFormatter={(v) => new Date(v).toLocaleDateString("en-US", { month: "short" })} fontSize={12} />
              <YAxis fontSize={12} tickFormatter={(v) => `$${Number(v) / 1000}k`} />
              <Tooltip formatter={(v: number) => formatCurrency(v)} />
              <Line type="monotone" dataKey="net_revenue" stroke="#1454b8" strokeWidth={2} dot={false} name="Net Revenue" />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Revenue by Category (YTD)</h3>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={byCategory?.data ?? []} layout="vertical" margin={{ left: 24 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eef0f3" />
              <XAxis type="number" fontSize={12} tickFormatter={(v) => `$${Number(v) / 1000}k`} />
              <YAxis type="category" dataKey="bucket" width={130} fontSize={11} tickFormatter={titleCase} />
              <Tooltip formatter={(v: number) => formatCurrency(v)} />
              <Bar dataKey="net" fill="#1454b8" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Revenue by Franchise</h3>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={franchises?.data ?? []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eef0f3" />
              <XAxis dataKey="name" fontSize={11} />
              <YAxis fontSize={12} tickFormatter={(v) => `$${Number(v) / 1000}k`} />
              <Tooltip formatter={(v: number) => formatCurrency(v)} />
              <Bar dataKey="revenue" fill="#175cd3" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Royalty Trend</h3>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={financial?.royaltyTrend ?? []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eef0f3" />
              <XAxis dataKey="month" tickFormatter={(v) => new Date(v).toLocaleDateString("en-US", { month: "short" })} fontSize={12} />
              <YAxis fontSize={12} tickFormatter={(v) => `$${Number(v) / 1000}k`} />
              <Tooltip formatter={(v: number) => formatCurrency(v)} />
              <Line type="monotone" dataKey="royalty" stroke="#b54708" strokeWidth={2} dot={false} name="Royalty" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
