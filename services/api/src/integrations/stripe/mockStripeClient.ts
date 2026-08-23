import { randomUUID } from "node:crypto";
import { config } from "../../config";
import { log } from "../../lib/observability";
import { signWebhookPayload, verifyWebhookSignature } from "./webhookSigning";
import type { CreateTransferInput, StripeClient, StripeWebhookEvent } from "./StripeClient";

const accounts = new Map<string, { payoutsEnabled: boolean; detailsSubmitted: boolean }>();

/**
 * In-memory mock of Stripe Connect used for local development and tests. Real webhooks arrive
 * asynchronously from Stripe's servers; this mock reproduces that by scheduling delayed HTTP calls
 * back into our own /api/webhooks/stripe endpoint with a correctly-signed payload, so the webhook
 * handler code path (signature verification, idempotency, state transitions) runs unmodified in dev.
 */
export class MockStripeClient implements StripeClient {
  async createConnectedAccount(franchiseId: string): Promise<{ stripeAccountId: string }> {
    const stripeAccountId = `acct_mock_${franchiseId.slice(0, 8)}`;
    accounts.set(stripeAccountId, { payoutsEnabled: true, detailsSubmitted: true });
    return { stripeAccountId };
  }

  async createAccountOnboardingLink(stripeAccountId: string): Promise<{ url: string }> {
    return { url: `${config.selfBaseUrl}/mock-stripe-onboarding/${stripeAccountId}` };
  }

  async getConnectedAccountStatus(stripeAccountId: string) {
    return accounts.get(stripeAccountId) ?? { payoutsEnabled: false, detailsSubmitted: false };
  }

  async createTransfer(input: CreateTransferInput): Promise<{ transferId: string }> {
    const transferId = `tr_mock_${randomUUID()}`;
    const payoutId = `po_mock_${randomUUID()}`;

    this.scheduleWebhook("payout.created", payoutId, transferId, input, 500);
    this.scheduleWebhook("payout.updated", payoutId, transferId, input, 1500, { status: "in_transit" });

    const willFail = input.metadata.simulateFailure === "true";
    if (willFail) {
      this.scheduleWebhook("payout.failed", payoutId, transferId, input, 3000, {
        failure_message: "Simulated bank rejection (mock)",
      });
    } else {
      this.scheduleWebhook("payout.paid", payoutId, transferId, input, 3000);
    }

    return { transferId };
  }

  private scheduleWebhook(
    type: string,
    payoutId: string,
    transferId: string,
    input: CreateTransferInput,
    delayMs: number,
    extra: Record<string, unknown> = {}
  ) {
    setTimeout(() => {
      const event: StripeWebhookEvent = {
        id: `evt_mock_${randomUUID()}`,
        type,
        data: {
          object: {
            id: payoutId,
            transfer_id: transferId,
            amount: input.amount,
            currency: input.currency,
            destination: input.destinationStripeAccountId,
            metadata: input.metadata,
            ...extra,
          },
        },
      };
      const body = JSON.stringify(event);
      const signature = signWebhookPayload(body, config.stripe.webhookSecret);

      fetch(`${config.selfBaseUrl}/api/webhooks/stripe`, {
        method: "POST",
        headers: { "content-type": "application/json", "stripe-signature": signature },
        body,
      }).catch((err) => log("error", "mock_stripe_webhook_delivery_failed", { type, error: String(err) }));
    }, delayMs);
  }

  constructWebhookEvent(rawBody: string, signatureHeader: string | undefined): StripeWebhookEvent {
    if (!verifyWebhookSignature(rawBody, signatureHeader, config.stripe.webhookSecret)) {
      throw new Error("Invalid Stripe webhook signature");
    }
    return JSON.parse(rawBody) as StripeWebhookEvent;
  }
}
