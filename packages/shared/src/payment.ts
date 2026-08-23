export const PAYMENT_STATUSES = [
  "READY",
  "INITIATED",
  "PROCESSING",
  "PAID",
  "FAILED",
  "REVERSED",
  "ON_HOLD",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  READY: ["INITIATED"],
  INITIATED: ["PROCESSING", "FAILED"],
  PROCESSING: ["PAID", "FAILED"],
  FAILED: ["ON_HOLD"],
  ON_HOLD: ["READY"],
  PAID: ["REVERSED"],
  REVERSED: [],
};

/** Maps Stripe payout.status values to internal PaymentStatus. */
export const STRIPE_PAYOUT_STATUS_MAP: Record<string, PaymentStatus> = {
  pending: "INITIATED",
  in_transit: "PROCESSING",
  paid: "PAID",
  failed: "FAILED",
  canceled: "FAILED",
};

export interface PaymentRecord {
  id: string;
  settlementId: string;
  franchiseId: string;
  amount: string;
  destinationBankMask: string;
  stripeTransferId: string | null;
  stripePayoutId: string | null;
  status: PaymentStatus;
  initiatedAt: string | null;
  expectedDate: string | null;
  idempotencyKey: string;
}

export const BANK_VERIFICATION_STATUSES = [
  "PENDING_VERIFICATION",
  "VERIFIED",
  "VERIFICATION_FAILED",
  "REAUTH_REQUIRED",
] as const;
export type BankVerificationStatus = (typeof BANK_VERIFICATION_STATUSES)[number];

export const BANK_ACCOUNT_STATUSES = ["PENDING", "ACTIVE", "INACTIVE", "SUSPENDED"] as const;
export type BankAccountStatus = (typeof BANK_ACCOUNT_STATUSES)[number];

export interface BankAccountSummary {
  id: string;
  franchiseId: string;
  institutionName: string;
  mask: string;
  accountType: string;
  verificationStatus: BankVerificationStatus;
  status: BankAccountStatus;
  connectedAt: string;
  lastValidatedAt: string | null;
}
