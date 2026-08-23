import { useAuth } from "../auth/AuthContext";
import { ExecutiveDashboard } from "./dashboard/ExecutiveDashboard";
import { FranchiseOwnerDashboard } from "./dashboard/FranchiseOwnerDashboard";

export function Dashboard() {
  const { user } = useAuth();
  if (!user) return null;

  const isFranchiseFacing = user.roles.every((r) => r === "FRANCHISE_OWNER" || r === "FRANCHISE_MANAGER");
  if (isFranchiseFacing && user.franchiseIds.length > 0) {
    return <FranchiseOwnerDashboard franchiseId={user.franchiseIds[0]} />;
  }
  return <ExecutiveDashboard />;
}
