import { useState } from "react";
import { DataTable } from "../components/DataTable";
import { StatusBadge } from "../components/StatusBadge";
import { useApi } from "../lib/useApi";
import { useAuth } from "../auth/AuthContext";
import { api, ApiError, newIdempotencyKey } from "../api/client";
import { formatCurrency, formatDate } from "../lib/format";

interface ReadySettlement {
  id: string;
  settlement_number: string;
  franchise_name: string;
  net_settlement: string;
  status: string;
}

interface PaymentRow {
  id: string;
  settlement_id: string;
  franchise_name: string;
  amount: string;
  institution_name: string;
  account_mask: string;
  stripe_transfer_id: string | null;
  stripe_payout_id: string | null;
  initiated_at: string | null;
  expected_date: string | null;
  status: string;
}

export function Payments() {
  const { hasRole } = useAuth();
  const { data, reload } = useApi<{ data: PaymentRow[] }>("/payments");
  const { data: readyData, reload: reloadReady } = useApi<{ data: ReadySettlement[] }>(
    "/settlements?status=READY_FOR_PAYMENT&pageSize=100"
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canInitiate = hasRole("FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN");

  async function initiate(settlementId: string) {
    if (!window.confirm("Release payment for this settlement? This will move real funds and cannot be undone.")) return;
    setBusyId(settlementId);
    setError(null);
    try {
      await api.post(`/payments/${settlementId}/initiate`, undefined, newIdempotencyKey());
      reload();
      reloadReady();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to initiate payment");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Payment Center</h2>
      <p className="muted">Franchise settlement payouts routed through Stripe Connect.</p>

      {canInitiate && (readyData?.data.length ?? 0) > 0 && (
        <>
          <div className="section-title" style={{ marginTop: 0 }}>Ready for Payment</div>
          {error && <p className="error-text">{error}</p>}
          <DataTable
            rows={readyData!.data}
            columns={[
              { key: "number", header: "Settlement #", render: (r) => r.settlement_number },
              { key: "franchise", header: "Franchise", render: (r) => r.franchise_name },
              { key: "net", header: "Net Amount", render: (r) => formatCurrency(r.net_settlement) },
              {
                key: "action",
                header: "",
                render: (r) => (
                  <button className="btn btn-primary" disabled={busyId === r.id} onClick={() => initiate(r.id)}>
                    {busyId === r.id ? "Initiating…" : "Initiate Payment"}
                  </button>
                ),
              },
            ]}
          />
        </>
      )}

      <div className="section-title">Payments</div>
      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No payments initiated yet."
        columns={[
          { key: "franchise", header: "Franchise", render: (r) => r.franchise_name },
          { key: "amount", header: "Amount", render: (r) => formatCurrency(r.amount) },
          { key: "bank", header: "Destination Bank", render: (r) => `${r.institution_name} •••• ${r.account_mask}` },
          { key: "transfer", header: "Stripe Transfer/Payout", render: (r) => r.stripe_payout_id ?? r.stripe_transfer_id ?? "—" },
          { key: "initiated", header: "Initiated", render: (r) => formatDate(r.initiated_at) },
          { key: "expected", header: "Expected", render: (r) => formatDate(r.expected_date) },
          { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
        ]}
      />
    </div>
  );
}
