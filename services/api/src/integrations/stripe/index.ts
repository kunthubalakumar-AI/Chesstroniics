import { config } from "../../config";
import type { StripeClient } from "./StripeClient";
import { MockStripeClient } from "./mockStripeClient";

/**
 * Real implementation would wrap the `stripe` npm SDK using a secret key from Secrets Manager, and
 * requires the Chesstronics/Stripe legal & funds-flow review referenced in docs/architecture.md
 * section 8 before an exact Connect pattern (destination charges vs. separate charges/transfers) is
 * chosen. Not implemented here since it requires a live Stripe account.
 */
function createRealStripeClient(): StripeClient {
  throw new Error(
    "Real Stripe client not configured. Set STRIPE_USE_MOCK=true for local dev, or implement " +
      "integrations/stripe/realStripeClient.ts using the `stripe` SDK + AWS Secrets Manager credentials."
  );
}

export const stripeClient: StripeClient = config.stripe.useMock ? new MockStripeClient() : createRealStripeClient();
export type { StripeClient, StripeWebhookEvent, CreateTransferInput } from "./StripeClient";
