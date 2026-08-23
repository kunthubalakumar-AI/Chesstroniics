import { describe, expect, it } from "vitest";
import { assertValidTransition } from "../src/modules/settlement/settlementStateMachine";
import { InvalidTransitionError } from "../src/lib/errors";

describe("settlement state machine", () => {
  it("allows the documented happy path", () => {
    const path: [string, string][] = [
      ["DRAFT", "GENERATED"],
      ["GENERATED", "PENDING_REVIEW"],
      ["PENDING_REVIEW", "FRANCHISE_APPROVED"],
      ["FRANCHISE_APPROVED", "FINANCE_APPROVED"],
      ["FINANCE_APPROVED", "READY_FOR_PAYMENT"],
      ["READY_FOR_PAYMENT", "PAYMENT_INITIATED"],
      ["PAYMENT_INITIATED", "PROCESSING"],
      ["PROCESSING", "PAID"],
    ];
    for (const [from, to] of path) {
      expect(() => assertValidTransition(from as any, to as any)).not.toThrow();
    }
  });

  it("rejects skipping the finance approval step", () => {
    expect(() => assertValidTransition("PENDING_REVIEW" as any, "READY_FOR_PAYMENT" as any)).toThrow(
      InvalidTransitionError
    );
  });

  it("rejects any transition out of a terminal state", () => {
    expect(() => assertValidTransition("PAID" as any, "PENDING_REVIEW" as any)).toThrow(InvalidTransitionError);
    expect(() => assertValidTransition("CANCELLED" as any, "DRAFT" as any)).toThrow(InvalidTransitionError);
  });

  it("allows a disputed settlement to route to manual review, and back out to recalculation", () => {
    expect(() => assertValidTransition("DISPUTED" as any, "MANUAL_REVIEW" as any)).not.toThrow();
    expect(() => assertValidTransition("MANUAL_REVIEW" as any, "GENERATED" as any)).not.toThrow();
  });

  it("rejects a failed payment retry that skips READY_FOR_PAYMENT", () => {
    expect(() => assertValidTransition("PAYMENT_FAILED" as any, "PAID" as any)).toThrow(InvalidTransitionError);
  });
});
