import { randomUUID } from "node:crypto";
import type { PlaidAccount, PlaidClient } from "./PlaidClient";

const MOCK_INSTITUTIONS = ["Bank of America", "Chase", "Wells Fargo", "Regions Bank"];

/**
 * Deterministic in-memory mock used for local development and automated tests. Implements the same
 * PlaidClient interface a real `plaid` SDK adapter would (see docs/sequences.md #1); swapping in the
 * real adapter behind PLAID_USE_MOCK=false is a config change, not a call-site change.
 */
export class MockPlaidClient implements PlaidClient {
  async createLinkToken(userId: string): Promise<{ linkToken: string }> {
    return { linkToken: `link-sandbox-${userId}-${randomUUID().slice(0, 8)}` };
  }

  async exchangePublicToken(publicToken: string): Promise<{ accessTokenRef: string; itemId: string }> {
    if (!publicToken.startsWith("public-sandbox-") && !publicToken.startsWith("public-mock-")) {
      throw new Error("Invalid public token");
    }
    return { accessTokenRef: `secret-ref:plaid-access-${randomUUID()}`, itemId: `item-${randomUUID()}` };
  }

  async createProcessorToken(): Promise<{ processorTokenRef: string }> {
    return { processorTokenRef: `secret-ref:stripe-processor-${randomUUID()}` };
  }

  async getAccounts(accessTokenRef: string): Promise<PlaidAccount[]> {
    const seedHash = Array.from(accessTokenRef).reduce((a, c) => a + c.charCodeAt(0), 0);
    return [
      {
        accountId: `acc-${randomUUID()}`,
        name: "Business Checking",
        mask: String(1000 + (seedHash % 9000)).slice(-4),
        type: "business_checking",
        institutionName: MOCK_INSTITUTIONS[seedHash % MOCK_INSTITUTIONS.length],
      },
    ];
  }

  verifyWebhook(): boolean {
    // Real adapter verifies the Plaid-Verification JWT header against Plaid's published JWKS.
    return true;
  }
}
