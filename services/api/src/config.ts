export const config = {
  env: process.env.NODE_ENV ?? "development",
  port: Number(process.env.PORT ?? 4000),
  selfBaseUrl: process.env.SELF_BASE_URL ?? `http://localhost:${process.env.PORT ?? 4000}`,
  jwtSecret: process.env.JWT_SECRET ?? "dev-only-secret-do-not-use-in-prod",
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "15m",
  refreshExpiresIn: process.env.REFRESH_EXPIRES_IN ?? "7d",
  authProvider: (process.env.AUTH_PROVIDER as "mock" | "cognito") ?? "mock",
  businessTimezone: process.env.BUSINESS_TIMEZONE ?? "America/New_York",
  webAppOrigin: process.env.WEB_APP_ORIGIN ?? "http://localhost:5173",
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY ?? "",
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? "whsec_mock_dev_secret",
    useMock: (process.env.STRIPE_USE_MOCK ?? "true") === "true",
  },
  plaid: {
    clientId: process.env.PLAID_CLIENT_ID ?? "",
    secret: process.env.PLAID_SECRET ?? "",
    env: process.env.PLAID_ENV ?? "sandbox",
    useMock: (process.env.PLAID_USE_MOCK ?? "true") === "true",
  },
  ses: {
    fromAddress: process.env.SES_FROM_ADDRESS ?? "no-reply@chesstronics.com",
    useMock: (process.env.SES_USE_MOCK ?? "true") === "true",
  },
  reports: {
    s3Bucket: process.env.REPORTS_S3_BUCKET ?? "",
    localDir: process.env.REPORTS_LOCAL_DIR ?? "./.local-reports",
  },
  approvalThresholds: {
    // Defaults only — the authoritative, editable values live in approval_rule (Administration > Approval Rules).
    midBand: Number(process.env.APPROVAL_MID_BAND ?? 5000),
    highBand: Number(process.env.APPROVAL_HIGH_BAND ?? 25000),
  },
};
