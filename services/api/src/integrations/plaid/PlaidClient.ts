export interface PlaidAccount {
  accountId: string;
  name: string;
  mask: string;
  type: string;
  institutionName: string;
}

export interface PlaidClient {
  createLinkToken(userId: string): Promise<{ linkToken: string }>;
  exchangePublicToken(publicToken: string): Promise<{ accessTokenRef: string; itemId: string }>;
  createProcessorToken(accessTokenRef: string, accountId: string): Promise<{ processorTokenRef: string }>;
  getAccounts(accessTokenRef: string): Promise<PlaidAccount[]>;
  verifyWebhook(rawBody: string, signatureHeader: string | undefined): boolean;
}
