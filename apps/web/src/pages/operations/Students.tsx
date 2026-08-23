import { useApi } from "../../lib/useApi";
import { DataTable } from "../../components/DataTable";
import { StatusBadge } from "../../components/StatusBadge";
import { formatDate } from "../../lib/format";

interface StudentRow {
  id: string;
  first_name: string;
  last_name: string;
  parent_email: string | null;
  status: string;
  enrolled_at: string;
}

export function Students() {
  const { data } = useApi<{ data: StudentRow[] }>("/students");
  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Students</h2>
      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No students found."
        columns={[
          { key: "name", header: "Name", render: (r) => `${r.first_name} ${r.last_name}` },
          { key: "parent", header: "Parent/Contact", render: (r) => r.parent_email ?? "—" },
          { key: "enrolled", header: "Enrolled", render: (r) => formatDate(r.enrolled_at) },
          { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
        ]}
      />
    </div>
  );
}
