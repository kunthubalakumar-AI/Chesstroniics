import { useApi } from "../../lib/useApi";
import { DataTable } from "../../components/DataTable";
import { StatusBadge } from "../../components/StatusBadge";
import { formatDate } from "../../lib/format";

interface PlayerRow {
  id: string;
  first_name: string;
  last_name: string;
  rating: number | null;
  status: string;
  registered_at: string;
}

export function Players() {
  const { data } = useApi<{ data: PlayerRow[] }>("/players");
  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Players</h2>
      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No players found."
        columns={[
          { key: "name", header: "Name", render: (r) => `${r.first_name} ${r.last_name}` },
          { key: "rating", header: "Rating", render: (r) => r.rating ?? "Unrated" },
          { key: "registered", header: "Registered", render: (r) => formatDate(r.registered_at) },
          { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
        ]}
      />
    </div>
  );
}
