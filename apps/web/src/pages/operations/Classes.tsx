import { useApi } from "../../lib/useApi";
import { DataTable } from "../../components/DataTable";

interface ClassRow {
  id: string;
  name: string;
  program_name: string;
  schedule: string | null;
  capacity: number | null;
}

export function Classes() {
  const { data } = useApi<{ data: ClassRow[] }>("/classes");
  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Classes</h2>
      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No classes found."
        columns={[
          { key: "name", header: "Class", render: (r) => r.name },
          { key: "program", header: "Program", render: (r) => r.program_name },
          { key: "schedule", header: "Schedule", render: (r) => r.schedule ?? "—" },
          { key: "capacity", header: "Capacity", render: (r) => r.capacity ?? "—" },
        ]}
      />
    </div>
  );
}
