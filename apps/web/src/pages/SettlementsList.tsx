import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useApi } from "../lib/useApi";
import { api, ApiError } from "../api/client";
import { DataTable } from "../components/DataTable";
import { StatusBadge } from "../components/StatusBadge";
import { formatCurrency, formatDate, titleCase } from "../lib/format";
import { SETTLEMENT_STATUSES } from "@chesstronics/shared";

interface SettlementRow {
  id: string;
  settlement_number: string;
  franchise_name: string;
  period_start: string;
  period_end: string;
  net_settlement: string;
  status: string;
}
interface Franchise { id: string; name: string }
interface FranchiseLocation { id: string; name: string }

export function SettlementsList() {
  const { hasRole } = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = useState("");
  const { data, reload } = useApi<{ data: SettlementRow[] }>(`/settlements?pageSize=100${status ? `&status=${status}` : ""}`, [status]);

  const canGenerate = hasRole("CORPORATE_ADMIN", "FINANCE_ANALYST");
  const [showForm, setShowForm] = useState(false);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ marginTop: 0 }}>Settlements</h2>
        {canGenerate && (
          <button className="btn btn-primary" onClick={() => setShowForm((s) => !s)}>
            Generate Settlement
          </button>
        )}
      </div>

      {showForm && <GenerateSettlementForm onDone={() => { setShowForm(false); reload(); }} />}

      <div className="filters-row">
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {SETTLEMENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {titleCase(s)}
            </option>
          ))}
        </select>
      </div>

      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No settlements found."
        onRowClick={(r) => navigate(`/settlements/${r.id}`)}
        columns={[
          { key: "number", header: "Settlement #", render: (r) => r.settlement_number },
          { key: "franchise", header: "Franchise", render: (r) => r.franchise_name },
          { key: "period", header: "Period", render: (r) => `${formatDate(r.period_start)} – ${formatDate(r.period_end)}` },
          { key: "net", header: "Net Settlement", render: (r) => formatCurrency(r.net_settlement) },
          { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
        ]}
      />
    </div>
  );
}

function GenerateSettlementForm({ onDone }: { onDone: () => void }) {
  const { data: franchises } = useApi<{ data: Franchise[] }>("/franchises");
  const [franchiseId, setFranchiseId] = useState("");
  const { data: locations } = useApi<{ data: FranchiseLocation[] }>(
    franchiseId ? `/franchises/${franchiseId}/locations` : null,
    [franchiseId]
  );
  const [locationId, setLocationId] = useState("");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    setError(null);
    setSubmitting(true);
    try {
      await api.post("/settlements/generate", { franchiseId, locationId, periodStart, periodEnd });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to generate settlement");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="card" style={{ marginBottom: 18 }}>
      <div className="filters-row" style={{ marginBottom: 0 }}>
        <select
          value={franchiseId}
          onChange={(e) => {
            setFranchiseId(e.target.value);
            setLocationId("");
          }}
        >
          <option value="">Select franchise…</option>
          {franchises?.data.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        <select value={locationId} onChange={(e) => setLocationId(e.target.value)} disabled={!franchiseId}>
          <option value="">Select location…</option>
          {locations?.data.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
        <input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
        <button
          className="btn btn-primary"
          disabled={!franchiseId || !locationId || !periodStart || !periodEnd || submitting}
          onClick={submit}
        >
          {submitting ? "Generating…" : "Generate"}
        </button>
      </div>
      {error && <p className="error-text">{error}</p>}
    </div>
  );
}
