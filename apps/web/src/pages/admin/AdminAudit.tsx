import { useState } from "react";
import { useApi } from "../../lib/useApi";
import { DataTable } from "../../components/DataTable";
import { formatDateTime, titleCase } from "../../lib/format";

interface AuditRow {
  id: string;
  timestamp: string;
  user_email: string;
  role: string;
  action: string;
  object_type: string;
  object_id: string | null;
  ip: string | null;
  correlation_id: string | null;
  result: string;
}

export function AdminAudit() {
  const [objectType, setObjectType] = useState("");
  const { data } = useApi<{ data: AuditRow[] }>(`/audit?pageSize=100${objectType ? `&objectType=${objectType}` : ""}`, [objectType]);

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Audit Logs</h2>
      <p className="muted">Append-only. No application role can update or delete these records.</p>
      <div className="filters-row">
        <select value={objectType} onChange={(e) => setObjectType(e.target.value)}>
          <option value="">All object types</option>
          <option value="settlement">Settlement</option>
          <option value="payment">Payment</option>
          <option value="bank_account">Bank Account</option>
          <option value="approval">Approval</option>
          <option value="royalty_rule_version">Royalty Rule Version</option>
          <option value="app_user">User</option>
        </select>
      </div>
      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No audit events found."
        columns={[
          { key: "timestamp", header: "Timestamp", render: (r) => formatDateTime(r.timestamp) },
          { key: "user", header: "User", render: (r) => r.user_email },
          { key: "role", header: "Role", render: (r) => titleCase(r.role) },
          { key: "action", header: "Action", render: (r) => titleCase(r.action) },
          { key: "object", header: "Object", render: (r) => `${titleCase(r.object_type)}${r.object_id ? ` #${r.object_id.slice(0, 8)}` : ""}` },
          { key: "ip", header: "IP", render: (r) => r.ip ?? "—" },
          { key: "result", header: "Result", render: (r) => r.result },
        ]}
      />
    </div>
  );
}
