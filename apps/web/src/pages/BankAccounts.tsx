import { useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { useApi } from "../lib/useApi";
import { api, ApiError } from "../api/client";
import { DataTable } from "../components/DataTable";
import { StatusBadge } from "../components/StatusBadge";
import { formatDate } from "../lib/format";

interface BankAccount {
  id: string;
  franchise_id: string;
  institution_name: string;
  account_mask: string;
  account_type: string;
  verification_status: string;
  status: string;
  connected_at: string;
  last_validated_at: string | null;
}
interface ChangeRequest {
  id: string;
  franchise_name: string;
  institution_name: string;
  account_mask: string;
  created_at: string;
}

export function BankAccounts() {
  const { user, hasRole } = useAuth();
  const { data, reload } = useApi<{ data: BankAccount[] }>("/banking/accounts");
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isFranchiseOwner = hasRole("FRANCHISE_OWNER");
  const isFinance = hasRole("FINANCE_APPROVER", "CORPORATE_ADMIN");
  const franchiseId = user?.franchiseIds[0];

  async function connectBank() {
    if (!franchiseId) return;
    setConnecting(true);
    setError(null);
    try {
      // In production this opens Plaid Link (hosted UI) which returns a real public_token after the
      // owner authenticates with their bank. The mock adapter used here for local dev/tests accepts
      // any "public-mock-*" token and returns deterministic sandbox account data.
      await api.post("/banking/plaid/link-token");
      await api.post("/banking/plaid/exchange-token", {
        publicToken: `public-mock-${crypto.randomUUID()}`,
        franchiseId,
      });
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to connect bank account");
    } finally {
      setConnecting(false);
    }
  }

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Bank Accounts</h2>

      {isFranchiseOwner && (
        <div className="btn-row">
          <button className="btn btn-primary" disabled={connecting} onClick={connectBank}>
            {connecting ? "Connecting…" : "Connect Bank Account (Plaid)"}
          </button>
        </div>
      )}
      {error && <p className="error-text">{error}</p>}

      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No bank accounts connected."
        columns={[
          { key: "institution", header: "Institution", render: (r) => `${r.institution_name} •••• ${r.account_mask}` },
          { key: "type", header: "Type", render: (r) => r.account_type },
          { key: "verification", header: "Verification", render: (r) => <StatusBadge status={r.verification_status} /> },
          { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
          { key: "connected", header: "Connected", render: (r) => formatDate(r.connected_at) },
          { key: "validated", header: "Last Validated", render: (r) => formatDate(r.last_validated_at) },
          ...(isFinance
            ? [
                {
                  key: "action",
                  header: "",
                  render: (r: BankAccount) =>
                    r.status !== "ACTIVE" && r.verification_status === "VERIFIED" ? (
                    <ActivateButton id={r.id} onDone={reload} />
                    ) : null,
                },
              ]
            : []),
        ]}
      />

      {isFinance && <PendingChangeRequests />}
    </div>
  );
}

function ActivateButton({ id, onDone }: { id: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  async function activate() {
    setBusy(true);
    try {
      await api.post(`/banking/accounts/${id}/activate`);
      onDone();
    } finally {
      setBusy(false);
    }
  }
  return (
    <button className="btn btn-primary" disabled={busy} onClick={activate}>
      {busy ? "Activating…" : "Activate"}
    </button>
  );
}

function PendingChangeRequests() {
  const { data, reload } = useApi<{ data: ChangeRequest[] }>("/banking/change-requests");
  return (
    <>
      <div className="section-title">Pending Bank Account Change Requests</div>
      <DataTable
        rows={data?.data ?? []}
        emptyLabel="No pending change requests."
        columns={[
          { key: "franchise", header: "Franchise", render: (r) => r.franchise_name },
          { key: "new", header: "New Account", render: (r) => `${r.institution_name} •••• ${r.account_mask}` },
          { key: "requested", header: "Requested", render: (r) => formatDate(r.created_at) },
          {
            key: "action",
            header: "",
            render: (r) => <ApproveChangeButton id={r.id} onDone={reload} />,
          },
        ]}
      />
    </>
  );
}

function ApproveChangeButton({ id, onDone }: { id: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  async function approve() {
    setBusy(true);
    try {
      await api.post(`/banking/accounts/${id}/approve-change`);
      onDone();
    } finally {
      setBusy(false);
    }
  }
  return (
    <button className="btn btn-primary" disabled={busy} onClick={approve}>
      {busy ? "Approving…" : "Approve"}
    </button>
  );
}
