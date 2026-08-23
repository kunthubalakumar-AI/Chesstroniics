import { describe, expect, it } from "vitest";
import { signWebhookPayload, verifyWebhookSignature } from "../src/integrations/stripe/webhookSigning";

describe("stripe webhook signature verification", () => {
  const secret = "whsec_test_secret";

  it("accepts a correctly signed payload", () => {
    const payload = JSON.stringify({ id: "evt_1", type: "payout.paid" });
    const header = signWebhookPayload(payload, secret);
    expect(verifyWebhookSignature(payload, header, secret)).toBe(true);
  });

  it("rejects a tampered payload", () => {
    const payload = JSON.stringify({ id: "evt_1", type: "payout.paid" });
    const header = signWebhookPayload(payload, secret);
    const tampered = JSON.stringify({ id: "evt_1", type: "payout.failed" });
    expect(verifyWebhookSignature(tampered, header, secret)).toBe(false);
  });

  it("rejects a payload signed with the wrong secret", () => {
    const payload = JSON.stringify({ id: "evt_1", type: "payout.paid" });
    const header = signWebhookPayload(payload, "wrong-secret");
    expect(verifyWebhookSignature(payload, header, secret)).toBe(false);
  });

  it("rejects a missing signature header", () => {
    expect(verifyWebhookSignature("{}", undefined, secret)).toBe(false);
  });
});
