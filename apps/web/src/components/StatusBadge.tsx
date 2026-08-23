import { titleCase } from "../lib/format";

type Tone = "green" | "amber" | "red" | "blue" | "gray";

// Consistent status coloring per docs/architecture UI spec: Green=Paid/Approved, Amber=Pending,
// Red=Failed/Rejected, Blue=Processing, Gray=Draft. Never color-only — the label text always renders too.
const TONE_MAP: Record<string, Tone> = {
  DRAFT: "gray",
  GENERATED: "gray",
  PENDING_REVIEW: "amber",
  PENDING: "amber",
  QUEUED: "amber",
  AWAITING_FRANCHISE_APPROVAL: "amber",
  AWAITING_FINANCE_REVIEW: "amber",
  AWAITING_FINANCE_APPROVAL: "amber",
  AWAITING_FINANCE_MANAGER_APPROVAL: "amber",
  AWAITING_CORPORATE_ADMIN_APPROVAL: "amber",
  ON_HOLD: "amber",
  MANUAL_REVIEW: "amber",
  BANK_VERIFICATION_REQUIRED: "amber",
  OPEN: "amber",
  IN_PROGRESS: "blue",
  PROCESSING: "blue",
  READY_FOR_PAYMENT: "blue",
  PAYMENT_INITIATED: "blue",
  INITIATED: "blue",
  READY: "blue",
  PENDING_VERIFICATION: "amber",
  FRANCHISE_APPROVED: "green",
  FINANCE_APPROVED: "green",
  APPROVED: "green",
  ACTIVE: "green",
  VERIFIED: "green",
  MATCHED: "green",
  PAID: "green",
  SENT: "green",
  SUCCEEDED: "green",
  RESOLVED: "green",
  REJECTED: "red",
  FAILED: "red",
  PAYMENT_FAILED: "red",
  CANCELLED: "red",
  DISPUTED: "red",
  EXCEPTION: "red",
  VERIFICATION_FAILED: "red",
  REVERSED: "red",
  CRITICAL: "red",
  HIGH: "red",
};

export function StatusBadge({ status }: { status: string }) {
  const tone = TONE_MAP[status] ?? "gray";
  return <span className={`badge badge-${tone}`}>{titleCase(status)}</span>;
}
