import { Link } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";
import { useApi } from "../../lib/useApi";
import { KpiCard } from "../../components/KpiCard";
import { StatusBadge } from "../../components/StatusBadge";
import { formatCurrency } from "../../lib/format";

interface FranchiseDashboard {
  currentMonthRevenue: string;
  pendingSettlement: string;
  ytdRevenue: string;
  ytdRoyalty: string;
  latestSettlement: { id: string; settlement_number: string; status: string; net_settlement: string; period_start: string; period_end: string } | null;
  bankAccount: { institution_name: string; account_mask: string; verification_status: string } | null;
}

export function FranchiseOwnerDashboard({ franchiseId }: { franchiseId: string }) {
  const { user } = useAuth();
  const { data, loading } = useApi<FranchiseDashboard>(`/franchises/${franchiseId}/dashboard`);

  if (loading || !data) return <div className="empty-state">Loading dashboard…</div>;

  const ytdEarnings = Number(data.ytdRevenue) - Number(data.ytdRoyalty);

  return (
    <div>
      <h2 style={{ margin: "0 0 2px" }}>Welcome, {user?.fullName}</h2>
      <p className="muted" style={{ marginTop: 0 }}>Franchise dashboard</p>

      <div className="kpi-grid">
        <KpiCard label="Current Month Revenue" value={formatCurrency(data.currentMonthRevenue)} />
        <KpiCard label="Pending Settlement" value={formatCurrency(data.pendingSettlement)} />
        <KpiCard label="YTD Revenue" value={formatCurrency(data.ytdRevenue)} />
        <KpiCard label="YTD Royalty" value={formatCurrency(data.ytdRoyalty)} />
        <KpiCard label="YTD Franchise Earnings" value={formatCurrency(ytdEarnings)} />
      </div>

      <div className="two-col">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Latest Settlement</h3>
          {data.latestSettlement ? (
            <>
              <p style={{ marginBottom: 4 }}>
                <strong>{data.latestSettlement.settlement_number}</strong> · {data.latestSettlement.period_start} –{" "}
                {data.latestSettlement.period_end}
              </p>
              <p style={{ marginBottom: 12 }}>
                Net Settlement: <strong>{formatCurrency(data.latestSettlement.net_settlement)}</strong>{" "}
                <StatusBadge status={data.latestSettlement.status} />
              </p>
              <Link to={`/settlements/${data.latestSettlement.id}`} className="btn btn-primary">
                Review Settlement
              </Link>
            </>
          ) : (
            <p className="muted">No settlement currently pending.</p>
          )}
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Bank Account</h3>
          {data.bankAccount ? (
            <>
              <p style={{ marginBottom: 4 }}>
                {data.bankAccount.institution_name} •••• {data.bankAccount.account_mask}
              </p>
              <p style={{ marginBottom: 12 }}>
                Status: <StatusBadge status={data.bankAccount.verification_status} />
              </p>
            </>
          ) : (
            <p className="muted">No bank account connected yet.</p>
          )}
          <Link to="/banking" className="btn btn-secondary">
            Manage Bank Account
          </Link>
        </div>
      </div>
    </div>
  );
}
