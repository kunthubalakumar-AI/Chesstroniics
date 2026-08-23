export const SETTLEMENT_STATUSES = [
  "DRAFT",
  "GENERATED",
  "PENDING_REVIEW",
  "FRANCHISE_APPROVED",
  "FINANCE_APPROVED",
  "READY_FOR_PAYMENT",
  "PAYMENT_INITIATED",
  "PROCESSING",
  "PAID",
  "REJECTED",
  "ON_HOLD",
  "PAYMENT_FAILED",
  "BANK_VERIFICATION_REQUIRED",
  "DISPUTED",
  "CANCELLED",
  "MANUAL_REVIEW",
] as const;

export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];

/** Explicit allow-list of legal settlement transitions. Source of truth for settlementStateMachine.ts. */
export const SETTLEMENT_TRANSITIONS: Record<SettlementStatus, SettlementStatus[]> = {
  DRAFT: ["GENERATED", "CANCELLED"],
  GENERATED: ["PENDING_REVIEW", "CANCELLED"],
  PENDING_REVIEW: ["FRANCHISE_APPROVED", "MANUAL_REVIEW", "REJECTED", "DISPUTED"],
  FRANCHISE_APPROVED: ["FINANCE_APPROVED", "MANUAL_REVIEW", "DISPUTED"],
  FINANCE_APPROVED: ["READY_FOR_PAYMENT", "MANUAL_REVIEW", "ON_HOLD"],
  READY_FOR_PAYMENT: ["PAYMENT_INITIATED", "BANK_VERIFICATION_REQUIRED", "ON_HOLD"],
  BANK_VERIFICATION_REQUIRED: ["READY_FOR_PAYMENT", "ON_HOLD"],
  PAYMENT_INITIATED: ["PROCESSING", "PAYMENT_FAILED"],
  PROCESSING: ["PAID", "PAYMENT_FAILED"],
  PAYMENT_FAILED: ["MANUAL_REVIEW", "READY_FOR_PAYMENT"],
  MANUAL_REVIEW: ["GENERATED", "ON_HOLD", "CANCELLED"],
  ON_HOLD: ["PENDING_REVIEW", "READY_FOR_PAYMENT", "CANCELLED"],
  DISPUTED: ["MANUAL_REVIEW"],
  PAID: [],
  REJECTED: [],
  CANCELLED: [],
};

export const REVENUE_CATEGORIES = [
  "CHESS_CLASSES",
  "ROBOTICS_CLASSES",
  "CHESS_TOURNAMENTS",
  "ROBOTICS_COMPETITIONS",
  "CAMPS",
  "WORKSHOPS",
  "STUDENT_REGISTRATIONS",
  "PLAYER_REGISTRATIONS",
  "MEMBERSHIPS",
  "MERCHANDISE",
  "SPECIAL_PROGRAMS",
  "ADJUSTMENTS",
  "REFUNDS",
  "DISCOUNTS",
  "OTHER",
] as const;

export type RevenueCategoryCode = (typeof REVENUE_CATEGORIES)[number];

export interface SettlementLineItem {
  category: RevenueCategoryCode;
  grossAmount: string;
  refundAmount: string;
  discountAmount: string;
  netAmount: string;
}

export interface SettlementSummary {
  id: string;
  franchiseId: string;
  franchiseName: string;
  locationId: string;
  periodStart: string;
  periodEnd: string;
  grossRevenue: string;
  eligibleRevenue: string;
  refundAmount: string;
  discountAmount: string;
  processingFee: string;
  royaltyRate: string;
  royaltyAmount: string;
  marketingFee: string;
  adjustmentAmount: string;
  netSettlement: string;
  currency: string;
  bankAccountId: string | null;
  royaltyRuleVersion: number;
  status: SettlementStatus;
  generatedAt: string | null;
  franchiseApprovedAt: string | null;
  financeApprovedAt: string | null;
  paymentInitiatedAt: string | null;
  paidAt: string | null;
  lineItems?: SettlementLineItem[];
}
