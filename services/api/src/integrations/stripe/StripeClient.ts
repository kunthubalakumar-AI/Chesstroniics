export interface CreateTransferInput {
  destinationStripeAccountId: string;
  amount: number; // major currency units, e.g. dollars
  currency: string;
  idempotencyKey: string;
  metadata: Record<string, string>;
}

export interface StripeWebhookEvent {
  id: string;
  type: string;
  data: Record<string, unknown>;
}

export interface StripeClient {
  createConnectedAccount(franchiseId: string): Promise<{ stripeAccountId: string }>;
  createAccountOnboardingLink(stripeAccountId: string): Promise<{ url: string }>;
  getConnectedAccountStatus(stripeAccountId: string): Promise<{ payoutsEnabled: boolean; detailsSubmitted: boolean }>;
  /** Moves the net franchise amount to the franchise's connected account. */
  createTransfer(input: CreateTransferInput): Promise<{ transferId: string }>;
  constructWebhookEvent(rawBody: string, signatureHeader: string | undefined): StripeWebhookEvent;
}
