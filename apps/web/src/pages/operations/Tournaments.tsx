import { useApi } from "../../lib/useApi";
import { DataTable } from "../../components/DataTable";
import { StatusBadge } from "../../components/StatusBadge";
import { formatCurrency, formatDate } from "../../lib/format";

interface TournamentRow {
  id: string;
  name: string;
  event_date: string;
  entry_fee: string;
  status: string;
}

export function Tournaments() {
  const { data } = useApi<{ data: TournamentRow[] }>("/tournaments");
  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Tournaments</h2>
      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No tournaments found."
        columns={[
          { key: "name", header: "Tournament", render: (r) => r.name },
          { key: "date", header: "Date", render: (r) => formatDate(r.event_date) },
          { key: "fee", header: "Entry Fee", render: (r) => formatCurrency(r.entry_fee) },
          { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
        ]}
      />
    </div>
  );
}
