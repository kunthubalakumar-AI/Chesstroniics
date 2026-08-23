export const ROLES = [
  "FRANCHISE_OWNER",
  "FRANCHISE_MANAGER",
  "FINANCE_ANALYST",
  "FINANCE_APPROVER",
  "FINANCE_MANAGER",
  "CORPORATE_ADMIN",
  "AUDITOR",
] as const;

export type Role = (typeof ROLES)[number];

/** Roles allowed to view every franchise rather than only their assigned scope. */
export const GLOBAL_VIEW_ROLES: Role[] = [
  "FINANCE_ANALYST",
  "FINANCE_APPROVER",
  "FINANCE_MANAGER",
  "CORPORATE_ADMIN",
  "AUDITOR",
];

export const FINANCE_APPROVAL_ROLES: Role[] = ["FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN"];

export const ROLES_REQUIRING_MFA: Role[] = ["CORPORATE_ADMIN", "FINANCE_APPROVER", "FINANCE_MANAGER"];
