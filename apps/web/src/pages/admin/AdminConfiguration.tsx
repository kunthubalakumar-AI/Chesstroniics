import { useState } from "react";
import { useApi } from "../../lib/useApi";
import { api } from "../../api/client";
import { titleCase } from "../../lib/format";

interface ConfigRow {
  key: string;
  value: unknown;
  updated_at: string;
}

export function AdminConfiguration() {
  const { data, reload } = useApi<{ data: ConfigRow[] }>("/admin/config");
  const [editing, setEditing] = useState<Record<string, string>>({});

  async function save(key: string) {
    const raw = editing[key];
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      value = raw;
    }
    await api.patch(`/admin/config/${key}`, { value });
    reload();
  }

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>System Configuration</h2>
      <p className="muted">Reporting schedule, settlement schedule, currency, timezone, and notification preferences.</p>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Setting</th>
              <th>Value (JSON)</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {(data?.data ?? []).map((row) => (
              <tr key={row.key}>
                <td>{titleCase(row.key)}</td>
                <td>
                  <input
                    type="text"
                    style={{ width: 320 }}
                    value={editing[row.key] ?? JSON.stringify(row.value)}
                    onChange={(e) => setEditing((prev) => ({ ...prev, [row.key]: e.target.value }))}
                  />
                </td>
                <td>
                  <button className="btn btn-primary" onClick={() => save(row.key)}>
                    Save
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
