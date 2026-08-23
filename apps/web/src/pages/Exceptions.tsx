import { useState } from "react";
import { useApi } from "../lib/useApi";
import { api, ApiError } from "../api/client";
import { DataTable } from "../components/DataTable";
import { StatusBadge } from "../components/StatusBadge";
import { formatDate, titleCase } from "../lib/format";

interface ExceptionRow {
  id: string;
  type: string;
  priority: string;
  status: string;
  franchise_name: string | null;
  owner_name: string | null;
  description: string | null;
  age_days: string;
  created_at: string;
}

export function Exceptions() {
  const { data, reload } = useApi<{ data: ExceptionRow[] }>("/exceptions");
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function resolve(id: string) {
    setError(null);
    try {
      await api.post(`/exceptions/${id}/resolve`, { resolutionNotes: notes || "Resolved." });
      setResolvingId(null);
      setNotes("");
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to resolve");
    }
  }

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Exception Workbench</h2>
      {error && <p className="error-text">{error}</p>}
      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No open exceptions. Everything is running cleanly."
        columns={[
          { key: "type", header: "Type", render: (r) => titleCase(r.type) },
          { key: "priority", header: "Priority", render: (r) => <StatusBadge status={r.priority} /> },
          { key: "franchise", header: "Franchise", render: (r) => r.franchise_name ?? "Corporate" },
          { key: "description", header: "Description", render: (r) => r.description ?? "—" },
          { key: "owner", header: "Owner", render: (r) => r.owner_name ?? "Unassigned" },
          { key: "created", header: "Created", render: (r) => formatDate(r.created_at) },
          { key: "age", header: "Age (days)", render: (r) => r.age_days },
          { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
          {
            key: "action",
            header: "",
            render: (r) =>
              resolvingId === r.id ? (
                <div style={{ display: "flex", gap: 6 }}>
                  <input type="text" placeholder="Resolution notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
                  <button className="btn btn-primary" onClick={() => resolve(r.id)}>
                    Save
                  </button>
                </div>
              ) : (
                <button className="btn btn-secondary" onClick={() => setResolvingId(r.id)}>
                  Resolve
                </button>
              ),
          },
        ]}
      />
    </div>
  );
}
