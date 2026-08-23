export interface Paginated<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface KpiSnapshot {
  label: string;
  value: string;
  deltaPct?: number;
  format: "currency" | "number" | "percent";
}

export interface AuditEventRecord {
  id: string;
  timestamp: string;
  userEmail: string;
  role: string;
  action: string;
  objectType: string;
  objectId: string;
  oldValue: unknown;
  newValue: unknown;
  ip: string;
  correlationId: string;
  result: "SUCCESS" | "FAILURE";
}

export interface ReconciliationRow {
  settlementId: string;
  franchiseName: string;
  internalAmount: string;
  stripeTransferAmount: string | null;
  stripePayoutAmount: string | null;
  payoutStatus: string | null;
  matchStatus: "MATCHED" | "PENDING" | "EXCEPTION";
}

export type DateRangePreset = "today" | "7d" | "month" | "quarter" | "year" | "custom";

export const NOTIFICATION_TEMPLATES = [
  "WELCOME",
  "BANK_LINKED",
  "BANK_VERIFIED",
  "BANK_VERIFICATION_PROBLEM",
  "SETTLEMENT_GENERATED",
  "SETTLEMENT_AWAITING_APPROVAL",
  "SETTLEMENT_APPROVED",
  "PAYMENT_INITIATED",
  "PAYMENT_COMPLETED",
  "PAYMENT_FAILED",
  "ADJUSTMENT_REQUESTED",
  "SETTLEMENT_DISPUTED",
  "REPORT_AVAILABLE",
] as const;
export type NotificationTemplate = (typeof NOTIFICATION_TEMPLATES)[number];
