import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth/AuthContext";
import { AppShell } from "./layout/AppShell";
import { Login } from "./pages/Login";
import { Dashboard } from "./pages/Dashboard";
import { Revenue } from "./pages/Revenue";
import { SettlementsList } from "./pages/SettlementsList";
import { SettlementDetail } from "./pages/SettlementDetail";
import { Payments } from "./pages/Payments";
import { Reconciliation } from "./pages/Reconciliation";
import { BankAccounts } from "./pages/BankAccounts";
import { Approvals } from "./pages/Approvals";
import { Exceptions } from "./pages/Exceptions";
import { Analytics } from "./pages/Analytics";
import { Reports } from "./pages/Reports";
import { Students } from "./pages/operations/Students";
import { Players } from "./pages/operations/Players";
import { Classes } from "./pages/operations/Classes";
import { Tournaments } from "./pages/operations/Tournaments";
import { AdminFranchises } from "./pages/admin/AdminFranchises";
import { AdminUsers } from "./pages/admin/AdminUsers";
import { AdminRoyaltyRules } from "./pages/admin/AdminRoyaltyRules";
import { AdminApprovalRules } from "./pages/admin/AdminApprovalRules";
import { AdminIntegrations } from "./pages/admin/AdminIntegrations";
import { AdminAudit } from "./pages/admin/AdminAudit";
import { AdminConfiguration } from "./pages/admin/AdminConfiguration";

function RequireAuth({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="empty-state">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        path="/"
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="revenue" element={<Revenue />} />
        <Route path="settlements" element={<SettlementsList />} />
        <Route path="settlements/:id" element={<SettlementDetail />} />
        <Route path="payments" element={<Payments />} />
        <Route path="reconciliation" element={<Reconciliation />} />
        <Route path="banking" element={<BankAccounts />} />
        <Route path="students" element={<Students />} />
        <Route path="players" element={<Players />} />
        <Route path="classes" element={<Classes />} />
        <Route path="tournaments" element={<Tournaments />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="reports" element={<Reports />} />
        <Route path="approvals" element={<Approvals />} />
        <Route path="exceptions" element={<Exceptions />} />
        <Route path="admin/franchises" element={<AdminFranchises />} />
        <Route path="admin/users" element={<AdminUsers />} />
        <Route path="admin/royalty-rules" element={<AdminRoyaltyRules />} />
        <Route path="admin/approval-rules" element={<AdminApprovalRules />} />
        <Route path="admin/integrations" element={<AdminIntegrations />} />
        <Route path="admin/audit" element={<AdminAudit />} />
        <Route path="admin/configuration" element={<AdminConfiguration />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
