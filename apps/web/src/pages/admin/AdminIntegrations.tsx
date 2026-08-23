import { useApi } from "../../lib/useApi";

interface IntegrationStatus {
  plaid: { mode: string; status: string };
  stripe: { mode: string; status: string };
  ses: { mode: string; status: string };
  recentWebhooks: { provider: string; processing_status: string; count: string }[];
}

export function AdminIntegrations() {
  const { data } = useApi<{ data: IntegrationStatus }>("/admin/integrations/status");
  if (!data) return <div className="empty-state">Loading…</div>;
  const s = data.data;

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Integrations</h2>
      <div className="kpi-grid">
        <IntegrationCard name="Plaid" mode={s.plaid.mode} status={s.plaid.status} />
        <IntegrationCard name="Stripe Connect" mode={s.stripe.mode} status={s.stripe.status} />
        <IntegrationCard name="Amazon SES" mode={s.ses.mode} status={s.ses.status} />
      </div>

      <div className="section-title">Webhook Health (last 24h)</div>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Provider</th>
              <th>Processing Status</th>
              <th>Count</th>
            </tr>
          </thead>
          <tbody>
            {s.recentWebhooks.length === 0 ? (
              <tr>
                <td colSpan={3} className="muted">
                  No webhook activity recorded yet.
                </td>
              </tr>
            ) : (
              s.recentWebhooks.map((w, i) => (
                <tr key={i}>
                  <td>{w.provider}</td>
                  <td>{w.processing_status}</td>
                  <td>{w.count}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function IntegrationCard({ name, mode, status }: { name: string; mode: string; status: string }) {
  return (
    <div className="kpi-card">
      <div className="kpi-label">{name}</div>
      <div className="kpi-value" style={{ fontSize: 16 }}>
        {status === "connected" ? "🟢 Connected" : "🔴 Disconnected"}
      </div>
      <div className="kpi-delta">{mode === "mock" ? "Sandbox / mock mode" : "Live credentials"}</div>
    </div>
  );
}
