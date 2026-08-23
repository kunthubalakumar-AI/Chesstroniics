import { useApi } from "../../lib/useApi";
import { DataTable } from "../../components/DataTable";
import { formatCurrency, titleCase } from "../../lib/format";

interface ApprovalRule {
  id: string;
  min_amount: string;
  max_amount: string | null;
  required_roles: string[];
  description: string | null;
}

export function AdminApprovalRules() {
  const { data } = useApi<{ data: ApprovalRule[] }>("/admin/approval-rules");

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Approval Rules</h2>
      <p className="muted">Configurable maker-checker thresholds — never hard-coded in application logic.</p>
      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No approval rules configured."
        columns={[
          { key: "min", header: "Min Amount", render: (r) => formatCurrency(r.min_amount) },
          { key: "max", header: "Max Amount", render: (r) => (r.max_amount ? formatCurrency(r.max_amount) : "No limit") },
          { key: "roles", header: "Required Approvers", render: (r) => r.required_roles.map(titleCase).join(" → ") },
          { key: "description", header: "Description", render: (r) => r.description ?? "—" },
        ]}
      />
    </div>
  );
}
