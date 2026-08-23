import type { Role } from "@chesstronics/shared";

export interface NavItem {
  label: string;
  path: string;
  roles?: Role[]; // omit = visible to all authenticated roles
}
export interface NavGroup {
  label: string;
  items: NavItem[];
}

const FINANCE_ROLES: Role[] = ["FINANCE_ANALYST", "FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN"];

// Mirrors docs/personas-and-navigation.md section 4 exactly.
export const NAV_GROUPS: NavGroup[] = [
  { label: "Overview", items: [{ label: "Dashboard", path: "/" }] },
  {
    label: "Financials",
    items: [
      { label: "Revenue", path: "/revenue" },
      { label: "Settlements", path: "/settlements" },
      { label: "Payments", path: "/payments", roles: [...FINANCE_ROLES] },
      { label: "Reconciliation", path: "/reconciliation", roles: [...FINANCE_ROLES] },
    ],
  },
  {
    label: "Operations",
    items: [
      { label: "Students", path: "/students" },
      { label: "Players", path: "/players" },
      { label: "Classes", path: "/classes" },
      { label: "Tournaments", path: "/tournaments" },
    ],
  },
  {
    label: "Banking",
    items: [
      { label: "Bank Accounts", path: "/banking", roles: ["FRANCHISE_OWNER", "FINANCE_APPROVER", "CORPORATE_ADMIN"] },
    ],
  },
  {
    label: "Insights",
    items: [
      { label: "Analytics", path: "/analytics" },
      { label: "Reports", path: "/reports" },
    ],
  },
  {
    label: "Workflow",
    items: [
      { label: "Approvals", path: "/approvals", roles: [...FINANCE_ROLES] },
      { label: "Exceptions", path: "/exceptions", roles: [...FINANCE_ROLES] },
    ],
  },
  {
    label: "Administration",
    items: [
      { label: "Franchises", path: "/admin/franchises", roles: ["CORPORATE_ADMIN"] },
      { label: "Users & Roles", path: "/admin/users", roles: ["CORPORATE_ADMIN"] },
      { label: "Royalty Rules", path: "/admin/royalty-rules", roles: ["CORPORATE_ADMIN"] },
      { label: "Approval Rules", path: "/admin/approval-rules", roles: ["CORPORATE_ADMIN"] },
      { label: "Integrations", path: "/admin/integrations", roles: ["CORPORATE_ADMIN"] },
      { label: "Audit Logs", path: "/admin/audit", roles: ["CORPORATE_ADMIN", "AUDITOR", ...FINANCE_ROLES] },
      { label: "Configuration", path: "/admin/configuration", roles: ["CORPORATE_ADMIN"] },
    ],
  },
];
