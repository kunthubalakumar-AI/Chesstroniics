import { config } from "../../config";
import type { PlaidClient } from "./PlaidClient";
import { MockPlaidClient } from "./mockPlaidClient";

/**
 * Real implementation would wrap the `plaid` npm SDK, reading client_id/secret from Secrets Manager
 * (see config/secrets.ts) and is intentionally not included here since it requires live credentials.
 * The interface (PlaidClient) and every call site are already production-shaped.
 */
function createRealPlaidClient(): PlaidClient {
  throw new Error(
    "Real Plaid client not configured. Set PLAID_USE_MOCK=true for local dev, or implement " +
      "integrations/plaid/realPlaidClient.ts using the `plaid` SDK + AWS Secrets Manager credentials."
  );
}

export const plaidClient: PlaidClient = config.plaid.useMock ? new MockPlaidClient() : createRealPlaidClient();
export type { PlaidClient, PlaidAccount } from "./PlaidClient";
