import { useState } from "react";
import { useApi } from "../../lib/useApi";
import { api, ApiError } from "../../api/client";
import { DataTable } from "../../components/DataTable";
import { StatusBadge } from "../../components/StatusBadge";

interface Franchise {
  id: string;
  name: string;
  territory: string | null;
  status: string;
}

export function AdminFranchises() {
  const { data, reload } = useApi<{ data: Franchise[] }>("/franchises");
  const [name, setName] = useState("");
  const [territory, setTerritory] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function create() {
    setSubmitting(true);
    setError(null);
    try {
      await api.post("/franchises", { name, territory: territory || undefined });
      setName("");
      setTerritory("");
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create franchise");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Franchises</h2>
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="filters-row" style={{ marginBottom: 0 }}>
          <input type="text" placeholder="Franchise name" value={name} onChange={(e) => setName(e.target.value)} />
          <input type="text" placeholder="Territory" value={territory} onChange={(e) => setTerritory(e.target.value)} />
          <button className="btn btn-primary" disabled={!name || submitting} onClick={create}>
            Add Franchise
          </button>
        </div>
        {error && <p className="error-text">{error}</p>}
      </div>
      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No franchises yet."
        columns={[
          { key: "name", header: "Name", render: (r) => r.name },
          { key: "territory", header: "Territory", render: (r) => r.territory ?? "—" },
          { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
        ]}
      />
    </div>
  );
}
