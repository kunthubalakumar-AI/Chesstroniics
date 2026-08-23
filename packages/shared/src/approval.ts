export const APPROVAL_STATUSES = [
  "AWAITING_FRANCHISE_APPROVAL",
  "AWAITING_FINANCE_REVIEW",
  "AWAITING_FINANCE_APPROVAL",
  "AWAITING_FINANCE_MANAGER_APPROVAL",
  "AWAITING_CORPORATE_ADMIN_APPROVAL",
  "ON_HOLD",
  "APPROVED",
  "REJECTED",
] as const;

export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export interface ApprovalRuleConfig {
  id: string;
  minAmount: string;
  maxAmount: string | null;
  requiredRoles: string[];
  description: string;
}

export interface ApprovalRecord {
  id: string;
  settlementId: string;
  franchiseName: string;
  amount: string;
  submittedAt: string;
  approvalLevel: string;
  currentApprover: string | null;
  ageInDays: number;
  status: ApprovalStatus;
}

export const EXCEPTION_TYPES = [
  "REVENUE_MISMATCH",
  "MISSING_TRANSACTION",
  "DUPLICATE_TRANSACTION",
  "BANK_VERIFICATION_FAILURE",
  "STRIPE_ONBOARDING_INCOMPLETE",
  "SETTLEMENT_DISCREPANCY",
  "FAILED_APPROVAL",
  "PAYMENT_FAILURE",
  "FAILED_WEBHOOK",
  "FAILED_NIGHTLY_PROCESS",
  "REPORT_GENERATION_FAILURE",
] as const;
export type ExceptionType = (typeof EXCEPTION_TYPES)[number];

export const EXCEPTION_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type ExceptionPriority = (typeof EXCEPTION_PRIORITIES)[number];

export const EXCEPTION_STATUSES = ["OPEN", "IN_PROGRESS", "RESOLVED", "WONT_FIX"] as const;
export type ExceptionStatus = (typeof EXCEPTION_STATUSES)[number];
