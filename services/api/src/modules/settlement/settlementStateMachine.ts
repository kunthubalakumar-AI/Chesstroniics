import { SETTLEMENT_TRANSITIONS, type SettlementStatus } from "@chesstronics/shared";
import { InvalidTransitionError } from "../../lib/errors";

/** Validates a settlement status transition against the explicit allow-list in packages/shared. */
export function assertValidTransition(from: SettlementStatus, to: SettlementStatus): void {
  const allowed = SETTLEMENT_TRANSITIONS[from] ?? [];
  if (!allowed.includes(to)) {
    throw new InvalidTransitionError(from, to);
  }
}
