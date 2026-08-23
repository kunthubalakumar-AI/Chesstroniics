import { useState } from "react";
import { useApi } from "../../lib/useApi";
import { api, ApiError } from "../../api/client";
import { DataTable } from "../../components/DataTable";
import { formatDate, formatPercent } from "../../lib/format";

interface RoyaltyRule {
  id: string;
  name: string;
  current_version: number | null;
  royalty_percentage: string | null;
  effective_date: string | null;
  expiration_date: string | null;
}
interface Franchise { id: string; name: string }

export function AdminRoyaltyRules() {
  const { data, reload } = useApi<{ data: RoyaltyRule[] }>("/royalty-rules");
  const { data: franchises } = useApi<{ data: Franchise[] }>("/franchises");

  const [name, setName] = useState("");
  const [franchiseId, setFranchiseId] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function createRule() {
    setError(null);
    try {
      const created = await api.post<{ data: { id: string } }>("/royalty-rules", {
        name,
        franchiseId: franchiseId || undefined,
      });
      setName("");
      await api.post(`/royalty-rules/${created.data.id}/versions`, {
        royaltyPercentage: 0.1,
        minRoyalty: 100,
        processingFeePct: 0.02,
        marketingFeePct: 0.01,
        promoWaiver: false,
        effectiveDate: new Date().toISOString().slice(0, 10),
      });
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create rule");
    }
  }

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Royalty Rules</h2>
      <p className="muted">
        Every change creates a new immutable version — historical settlements always reference the version they
        were computed with (see docs/security-model.md, Critical Financial Control #8).
      </p>

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="filters-row" style={{ marginBottom: 0 }}>
          <input type="text" placeholder="Rule name" value={name} onChange={(e) => setName(e.target.value)} />
          <select value={franchiseId} onChange={(e) => setFranchiseId(e.target.value)}>
            <option value="">Corporate default (all franchises)</option>
            {franchises?.data.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <button className="btn btn-primary" disabled={!name} onClick={createRule}>
            Create Rule (10% starter version)
          </button>
        </div>
        {error && <p className="error-text">{error}</p>}
      </div>

      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No royalty rules configured yet."
        columns={[
          { key: "name", header: "Rule", render: (r) => r.name },
          { key: "version", header: "Current Version", render: (r) => r.current_version ?? "—" },
          { key: "rate", header: "Royalty Rate", render: (r) => formatPercent(r.royalty_percentage) },
          { key: "effective", header: "Effective", render: (r) => formatDate(r.effective_date) },
          { key: "expires", header: "Expires", render: (r) => formatDate(r.expiration_date) },
        ]}
      />
    </div>
  );
}
