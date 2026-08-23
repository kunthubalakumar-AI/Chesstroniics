import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useApi } from "../lib/useApi";
import { api, ApiError } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import { formatCurrency, formatDate, formatDateTime, formatPercent, titleCase } from "../lib/format";

interface SettlementDetailResponse {
  data: {
    id: string;
    settlement_number: string;
    franchise_name: string;
    period_start: string;
    period_end: string;
    status: string;
    gross_revenue: string;
    eligible_revenue: string;
    refund_amount: string;
    discount_amount: string;
    processing_fee: string;
    royalty_rate: string;
    royalty_amount: string;
    marketing_fee: string;
    adjustment_amount: string;
    net_settlement: string;
    institution_name: string | null;
    account_mask: string | null;
  };
  lineItems: { category_code: string; gross_amount: string; refund_amount: string; discount_amount: string; net_amount: string }[];
  adjustments: { id: string; type: string; amount: string; reason: string; status: string }[];
  approvals: { id: string; step: string; status: string; decided_at: string | null }[];
  timeline: { id: string; timestamp: string; action: string; user_email: string; result: string }[];
}

export function SettlementDetail() {
  const { id } = useParams<{ id: string }>();
  const { hasRole } = useAuth();
  const { data, reload } = useApi<SettlementDetailResponse>(`/settlements/${id}`, [id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDispute, setShowDispute] = useState(false);

  if (!data) return <div className="empty-state">Loading settlement…</div>;
  const s = data.data;

  async function act(action: "approve" | "reject") {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/settlements/${id}/${action}`);
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  const canFranchiseApprove = hasRole("FRANCHISE_OWNER") && s.status === "PENDING_REVIEW";

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h2 style={{ margin: "0 0 2px" }}>Settlement {s.settlement_number}</h2>
          <p className="muted" style={{ margin: 0 }}>
            {s.franchise_name} · {formatDate(s.period_start)} – {formatDate(s.period_end)}
          </p>
        </div>
        <StatusBadge status={s.status} />
      </div>

      <div className="btn-row">
        {canFranchiseApprove && (
          <>
            <button className="btn btn-primary" disabled={busy} onClick={() => act("approve")}>
              Approve Settlement
            </button>
            <button className="btn btn-secondary" disabled={busy} onClick={() => setShowDispute((v) => !v)}>
              Request Adjustment / Dispute
            </button>
            <button className="btn btn-danger" disabled={busy} onClick={() => act("reject")}>
              Reject
            </button>
          </>
        )}
        <button className="btn btn-secondary" onClick={() => window.print()}>
          Download Statement
        </button>
      </div>
      {error && <p className="error-text">{error}</p>}
      {showDispute && <DisputeForm settlementId={id!} onDone={() => { setShowDispute(false); reload(); }} />}

      <div className="two-col">
        <div>
          <div className="section-title" style={{ marginTop: 0 }}>Revenue</div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Gross</th>
                  <th>Refunds</th>
                  <th>Discounts</th>
                  <th>Net</th>
                </tr>
              </thead>
              <tbody>
                {data.lineItems.map((li) => (
                  <tr key={li.category_code}>
                    <td>{titleCase(li.category_code)}</td>
                    <td>{formatCurrency(li.gross_amount)}</td>
                    <td>{formatCurrency(li.refund_amount)}</td>
                    <td>{formatCurrency(li.discount_amount)}</td>
                    <td>{formatCurrency(li.net_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="section-title">Adjustments</div>
          {data.adjustments.length === 0 ? (
            <p className="muted">No adjustments recorded.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Amount</th>
                    <th>Reason</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.adjustments.map((a) => (
                    <tr key={a.id}>
                      <td>{titleCase(a.type)}</td>
                      <td>{formatCurrency(a.amount)}</td>
                      <td>{a.reason}</td>
                      <td>
                        <StatusBadge status={a.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="section-title">Royalty</div>
          <div className="card">
            <Row label="Eligible Revenue" value={formatCurrency(s.eligible_revenue)} />
            <Row label="Royalty Rate" value={formatPercent(s.royalty_rate)} />
            <Row label="Royalty Amount" value={formatCurrency(s.royalty_amount)} />
            <Row label="Marketing Fee" value={formatCurrency(s.marketing_fee)} />
            <Row label="Processing Fee" value={formatCurrency(s.processing_fee)} />
          </div>

          <div className="section-title">Final Settlement</div>
          <div className="card">
            <Row label="Gross Revenue" value={formatCurrency(s.gross_revenue)} />
            <Row label="Refunds" value={formatCurrency(s.refund_amount)} />
            <Row label="Discounts" value={formatCurrency(s.discount_amount)} />
            <Row label="Adjustments" value={formatCurrency(s.adjustment_amount)} />
            <Row label="Royalty" value={`- ${formatCurrency(s.royalty_amount)}`} />
            <Row label="Net Franchise Payment" value={formatCurrency(s.net_settlement)} strong />
          </div>
        </div>

        <div>
          <div className="section-title" style={{ marginTop: 0 }}>Destination</div>
          <div className="card" style={{ marginBottom: 20 }}>
            {s.institution_name ? (
              <p style={{ margin: 0 }}>
                {s.institution_name} •••• {s.account_mask}
              </p>
            ) : (
              <p className="muted" style={{ margin: 0 }}>No bank account linked yet.</p>
            )}
          </div>

          <div className="section-title" style={{ marginTop: 0 }}>Approval Timeline</div>
          <div className="card">
            <ul className="timeline">
              {data.timeline.map((t) => (
                <li key={t.id}>
                  <strong>{titleCase(t.action)}</strong>
                  <div className="meta">
                    {t.user_email} · {formatDateTime(t.timestamp)}
                  </div>
                </li>
              ))}
              {data.timeline.length === 0 && <li className="muted">No activity yet.</li>}
            </ul>
          </div>

          {data.approvals.length > 0 && (
            <>
              <div className="section-title">Finance Approval Chain</div>
              <div className="card">
                <ul className="timeline">
                  {data.approvals.map((a) => (
                    <li key={a.id}>
                      {titleCase(a.step)} — <StatusBadge status={a.status} />
                      {a.decided_at && <div className="meta">{formatDateTime(a.decided_at)}</div>}
                    </li>
                  ))}
                </ul>
              </div>
              <p className="muted" style={{ fontSize: 12 }}>
                Manage decisions from the <Link to="/approvals">Approval Center</Link>.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", fontWeight: strong ? 700 : 400 }}>
      <span className={strong ? undefined : "muted"}>{label}</span>
      <span>{value}</span>
    </div>
  );
}

function DisputeForm({ settlementId, onDone }: { settlementId: string; onDone: () => void }) {
  const [reasonCategory, setReasonCategory] = useState("Revenue Discrepancy");
  const [comments, setComments] = useState("");
  const [amountDisputed, setAmountDisputed] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      await api.post(`/settlements/${settlementId}/dispute`, {
        reasonCategory,
        comments,
        amountDisputed: amountDisputed ? Number(amountDisputed) : undefined,
      });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to submit");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="card" style={{ marginBottom: 18 }}>
      <div className="field">
        <label>Reason Category</label>
        <select value={reasonCategory} onChange={(e) => setReasonCategory(e.target.value)}>
          <option>Revenue Discrepancy</option>
          <option>Missing Transaction</option>
          <option>Royalty Calculation Error</option>
          <option>Other</option>
        </select>
      </div>
      <div className="field">
        <label>Amount Disputed (optional)</label>
        <input type="number" value={amountDisputed} onChange={(e) => setAmountDisputed(e.target.value)} />
      </div>
      <div className="field">
        <label>Comments</label>
        <textarea value={comments} onChange={(e) => setComments(e.target.value)} rows={3} style={{ width: "100%" }} />
      </div>
      {error && <p className="error-text">{error}</p>}
      <button className="btn btn-primary" disabled={submitting} onClick={submit}>
        Submit
      </button>
    </div>
  );
}
