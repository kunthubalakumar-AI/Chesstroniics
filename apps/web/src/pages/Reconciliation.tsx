import { useApi } from "../lib/useApi";
import { DataTable } from "../components/DataTable";
import { formatCurrency } from "../lib/format";

interface ReconciliationRow {
  settlement_id: string;
  settlement_number: string;
  franchise_name: string;
  net_settlement: string;
  payment_amount: string | null;
  payout_status: string | null;
  stripe_transfer_id: string | null;
  stripe_payout_id: string | null;
  matchStatus: "MATCHED" | "PENDING" | "EXCEPTION";
}

const TONE: Record<ReconciliationRow["matchStatus"], string> = {
  MATCHED: "badge-green",
  PENDING: "badge-amber",
  EXCEPTION: "badge-red",
};

export function Reconciliation() {
  const { data } = useApi<{ data: ReconciliationRow[] }>("/reconciliation");

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Reconciliation</h2>
      <p className="muted">
        Compares internal settlement amounts against Stripe transfer/payout amounts and status.
        <span className={`badge ${TONE.MATCHED}`} style={{ marginLeft: 10 }}>Matched</span>
        <span className={`badge ${TONE.PENDING}`} style={{ marginLeft: 6 }}>Pending</span>
        <span className={`badge ${TONE.EXCEPTION}`} style={{ marginLeft: 6 }}>Exception</span>
      </p>
      <DataTable
        rows={data?.data ?? []}
        emptyLabel="Nothing to reconcile yet."
        columns={[
          { key: "number", header: "Settlement #", render: (r) => r.settlement_number },
          { key: "franchise", header: "Franchise", render: (r) => r.franchise_name },
          { key: "internal", header: "Internal Amount", render: (r) => formatCurrency(r.net_settlement) },
          { key: "stripe", header: "Stripe Amount", render: (r) => formatCurrency(r.payment_amount) },
          { key: "payoutStatus", header: "Payout Status", render: (r) => r.payout_status ?? "—" },
          { key: "match", header: "Match Status", render: (r) => <span className={`badge ${TONE[r.matchStatus]}`}>{r.matchStatus}</span> },
        ]}
      />
    </div>
  );
}
