import { useState } from "react";
import { Link } from "react-router-dom";
import { useApi } from "../lib/useApi";
import { api, ApiError } from "../api/client";
import { DataTable } from "../components/DataTable";
import { StatusBadge } from "../components/StatusBadge";
import { formatCurrency, formatDate, titleCase } from "../lib/format";

interface ApprovalRow {
  id: string;
  settlement_id: string;
  franchise_name: string;
  step: string;
  amount: string;
  status: string;
  age_days: string;
  created_at: string;
}

export function Approvals() {
  const { data, reload } = useApi<{ data: ApprovalRow[] }>("/approvals");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(id: string, decision: "APPROVE" | "REJECT" | "HOLD") {
    if (decision === "APPROVE" && !window.confirm("Confirm approval? This may release the settlement for payment.")) return;
    setBusyId(id);
    setError(null);
    try {
      await api.post(`/approvals/${id}/decision`, { decision });
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Decision failed");
    } finally {
      setBusyId(null);
    }
  }

  const pending = (data?.data ?? []).filter((a) => a.status === "PENDING");

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Approval Center</h2>
      <p className="muted">Finance maker-checker queue — approval steps required per docs/state-machines.md.</p>
      {error && <p className="error-text">{error}</p>}
      <DataTable
        rows={pending}
        emptyLabel="No approvals pending."
        columns={[
          {
            key: "settlement",
            header: "Settlement",
            render: (r) => <Link to={`/settlements/${r.settlement_id}`}>View</Link>,
          },
          { key: "franchise", header: "Franchise", render: (r) => r.franchise_name },
          { key: "amount", header: "Amount", render: (r) => formatCurrency(r.amount) },
          { key: "level", header: "Approval Level", render: (r) => titleCase(r.step) },
          { key: "submitted", header: "Submitted", render: (r) => formatDate(r.created_at) },
          { key: "age", header: "Age (days)", render: (r) => r.age_days },
          { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
          {
            key: "actions",
            header: "",
            render: (r) => (
              <div className="btn-row" style={{ margin: 0 }}>
                <button className="btn btn-primary" disabled={busyId === r.id} onClick={() => decide(r.id, "APPROVE")}>
                  Approve
                </button>
                <button className="btn btn-secondary" disabled={busyId === r.id} onClick={() => decide(r.id, "HOLD")}>
                  Hold
                </button>
                <button className="btn btn-danger" disabled={busyId === r.id} onClick={() => decide(r.id, "REJECT")}>
                  Reject
                </button>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
