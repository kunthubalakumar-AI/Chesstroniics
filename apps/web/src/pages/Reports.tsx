import { useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { useApi } from "../lib/useApi";
import { api, ApiError, getAccessToken } from "../api/client";
import { DataTable } from "../components/DataTable";
import { formatDateTime, titleCase } from "../lib/format";

interface ReportRow {
  id: string;
  report_type: string;
  format: string;
  period_start: string | null;
  period_end: string | null;
  generated_at: string;
  s3_key: string;
}

const REPORT_TYPES = ["DAILY_FINANCIAL", "STUDENT_ANALYTICS", "TOURNAMENT_ANALYTICS", "REVENUE_ANALYTICS"] as const;

export function Reports() {
  const { hasRole } = useAuth();
  const { data, reload } = useApi<{ data: ReportRow[] }>("/reports");
  const canGenerate = hasRole("FINANCE_ANALYST", "FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN");

  const [type, setType] = useState<(typeof REPORT_TYPES)[number]>("DAILY_FINANCIAL");
  const [format, setFormat] = useState("CSV");
  const [periodStart, setPeriodStart] = useState(new Date().toISOString().slice(0, 10));
  const [periodEnd, setPeriodEnd] = useState(new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  async function generate() {
    setGenerating(true);
    setError(null);
    try {
      await api.post("/reports/generate", { type, format, periodStart, periodEnd });
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to generate report");
    } finally {
      setGenerating(false);
    }
  }

  function download(id: string) {
    // A real deployment returns a short-lived S3 pre-signed URL instead of proxying through the API.
    fetch(`/api/reports/${id}/download`, { headers: { Authorization: `Bearer ${getAccessToken()}` } })
      .then((r) => r.blob())
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `report-${id}`;
        a.click();
        URL.revokeObjectURL(url);
      });
  }

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Reports</h2>

      {canGenerate && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="filters-row" style={{ marginBottom: 0 }}>
            <select value={type} onChange={(e) => setType(e.target.value as typeof type)}>
              {REPORT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {titleCase(t)}
                </option>
              ))}
            </select>
            <select value={format} onChange={(e) => setFormat(e.target.value)}>
              <option value="CSV">CSV</option>
              <option value="JSON">JSON</option>
              <option value="PDF">PDF</option>
              <option value="XLSX">XLSX</option>
            </select>
            <input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
            <input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
            <button className="btn btn-primary" disabled={generating} onClick={generate}>
              {generating ? "Generating…" : "Generate Report"}
            </button>
          </div>
          {error && <p className="error-text">{error}</p>}
        </div>
      )}

      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No reports generated yet."
        columns={[
          { key: "type", header: "Type", render: (r) => titleCase(r.report_type) },
          { key: "format", header: "Format", render: (r) => r.format },
          { key: "period", header: "Period", render: (r) => (r.period_start ? `${r.period_start} – ${r.period_end}` : "—") },
          { key: "generated", header: "Generated", render: (r) => formatDateTime(r.generated_at) },
          {
            key: "download",
            header: "",
            render: (r) => (
              <button className="btn btn-secondary" onClick={() => download(r.id)}>
                Download
              </button>
            ),
          },
        ]}
      />
    </div>
  );
}
