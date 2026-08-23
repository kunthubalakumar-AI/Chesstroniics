import { useState } from "react";
import { ROLES, type Role } from "@chesstronics/shared";
import { useApi } from "../../lib/useApi";
import { api, ApiError } from "../../api/client";
import { DataTable } from "../../components/DataTable";
import { StatusBadge } from "../../components/StatusBadge";
import { formatDate, titleCase } from "../../lib/format";

interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  status: string;
  mfa_enabled: boolean;
  last_login_at: string | null;
  roles: { role: string; franchiseId: string | null }[];
}
interface Franchise { id: string; name: string }

export function AdminUsers() {
  const { data, reload } = useApi<{ data: AdminUser[] }>("/admin/users");
  const { data: franchises } = useApi<{ data: Franchise[] }>("/franchises");

  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<Role>("FRANCHISE_OWNER");
  const [franchiseId, setFranchiseId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function create() {
    setSubmitting(true);
    setError(null);
    try {
      await api.post("/admin/users", {
        email,
        fullName,
        roles: [role],
        franchiseId: franchiseId || undefined,
        temporaryPassword: "ChessDemo!2026",
      });
      setEmail("");
      setFullName("");
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create user");
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleStatus(u: AdminUser) {
    await api.patch(`/admin/users/${u.id}`, { status: u.status === "ACTIVE" ? "DISABLED" : "ACTIVE" });
    reload();
  }
  async function resetMfa(u: AdminUser) {
    await api.patch(`/admin/users/${u.id}`, { resetMfa: true });
    reload();
  }

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Users &amp; Roles</h2>

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="filters-row" style={{ marginBottom: 0, flexWrap: "wrap" }}>
          <input type="text" placeholder="Full name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          <input type="text" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {titleCase(r)}
              </option>
            ))}
          </select>
          <select value={franchiseId} onChange={(e) => setFranchiseId(e.target.value)}>
            <option value="">No franchise scope (global)</option>
            {franchises?.data.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <button className="btn btn-primary" disabled={!email || !fullName || submitting} onClick={create}>
            Add User
          </button>
        </div>
        {error && <p className="error-text">{error}</p>}
      </div>

      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No users yet."
        columns={[
          { key: "name", header: "Name", render: (r) => r.full_name },
          { key: "email", header: "Email", render: (r) => r.email },
          { key: "roles", header: "Roles", render: (r) => r.roles.map((x) => titleCase(x.role)).join(", ") },
          { key: "mfa", header: "MFA", render: (r) => (r.mfa_enabled ? "Enabled" : "Disabled") },
          { key: "lastLogin", header: "Last Login", render: (r) => formatDate(r.last_login_at) },
          { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
          {
            key: "actions",
            header: "",
            render: (r) => (
              <div className="btn-row" style={{ margin: 0 }}>
                <button className="btn btn-secondary" onClick={() => toggleStatus(r)}>
                  {r.status === "ACTIVE" ? "Disable" : "Activate"}
                </button>
                <button className="btn btn-secondary" onClick={() => resetMfa(r)}>
                  Reset MFA
                </button>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
