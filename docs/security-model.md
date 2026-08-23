# Security Model

## 1. Identity & Access

- **Amazon Cognito** User Pool is the identity provider. Cognito Groups map 1:1 to application roles
  (`FRANCHISE_OWNER`, `FRANCHISE_MANAGER`, `FINANCE_ANALYST`, `FINANCE_APPROVER`, `FINANCE_MANAGER`,
  `CORPORATE_ADMIN`, `AUDITOR`). Franchise scoping (which franchise(s) a user may see) is stored in the app
  database (`user_role.franchise_id`), not in Cognito, since it changes independently of role.
- API Gateway uses a **Cognito JWT Authorizer**; Lambda handlers additionally verify `roles` and `franchiseScope`
  claims via `services/api/src/lib/rbac.ts` — never trust the frontend to hide unauthorized actions.
- MFA is **required** for `CORPORATE_ADMIN`, `FINANCE_APPROVER`, `FINANCE_MANAGER`, and for any bank-account-change
  approval or settlement approval above the configured high threshold, enforced both at the Cognito group MFA
  policy and re-checked server-side on the specific action (`requireStepUpMfa` middleware).
- Local dev/test uses a mock Cognito-compatible JWT issuer (`services/api/src/modules/auth/mockCognito.ts`) so the
  same RBAC/JWT code path runs identically in dev and prod; swapping in real Cognito is a config change
  (`AUTH_PROVIDER=cognito`), not a code change.
- Federation extension points (SAML/OIDC, Google Workspace, Microsoft Entra ID) are Cognito Identity Provider
  configuration in `infra/lib/identity-stack.ts` — no application code changes required.

## 2. Data Protection

| Control | Implementation |
|---|---|
| Encryption in transit | TLS 1.2+ enforced at CloudFront, API Gateway, and RDS/Aurora connection strings (`sslmode=require`) |
| Encryption at rest | KMS customer-managed keys for Aurora, S3 (reports + SPA bucket), CloudWatch Logs, EBS/snapshots, Secrets Manager |
| Secrets | Plaid client secret, Stripe API keys, Stripe/Plaid webhook signing secrets, DB credentials all in Secrets Manager; never in source, env files committed to git, or client bundles |
| Sensitive data masking | Bank account numbers/routing numbers are never stored in full app-side (Plaid processor tokens / Stripe connected accounts hold the sensitive data); UI and API only ever return `institutionName` + `mask` (`•••• 1234`) |
| PII minimization | Only identifiers and masked metadata are persisted for banking; access/processor tokens live only in Secrets Manager / Stripe, referenced by opaque IDs |

## 3. Application-Level Controls

- **RBAC** middleware (`services/api/src/lib/rbac.ts`) on every route; deny-by-default.
- **Franchise scoping** middleware ensures Owner/Manager roles can only query rows where `franchise_id` is in their
  assigned set — enforced in SQL (`WHERE franchise_id = ANY($scope)`), not just in application logic.
- **Maker-checker** enforced server-side (`approvalService.assertNotSelfApproval`) — see `docs/state-machines.md`.
- **Idempotency**: all mutating financial endpoints (`/payments/*/initiate`) require an `Idempotency-Key` header;
  keys are stored (`payment.idempotency_key UNIQUE`) so replays return the original result instead of double-executing.
- **Webhook verification**: Stripe webhooks verified via `stripe.webhooks.constructEvent` with the signing secret;
  Plaid webhooks verified via JWT signature per Plaid's webhook verification scheme. Both are recorded in
  `webhook_event` keyed by `(provider, event_id)` with a unique constraint to guarantee idempotent processing, and
  return `200` immediately while heavy processing is pushed to SQS.
- **Session security**: short-lived JWT access tokens + refresh tokens, configurable idle/absolute session timeout,
  account lockout after N failed logins (`app_user.failed_login_count`, `locked_until`).
- **Input validation**: `zod` schemas on every mutating endpoint; parameterized SQL only (no string-built queries) —
  prevents SQL injection.
- **Web security headers**: `helmet` middleware sets CSP, `X-Frame-Options`, `X-Content-Type-Options`,
  `Strict-Transport-Security`, `Referrer-Policy`.
- **CSRF**: cookie-based refresh tokens use `SameSite=Strict` + double-submit token; bearer-token API calls are not
  CSRF-vulnerable by design.
- **Rate limiting**: API Gateway usage plans + per-IP/per-user throttling in front of Lambda; `express-rate-limit`
  equivalent for local dev server.
- **Perimeter**: AWS WAF in front of CloudFront and API Gateway (managed rule groups: SQLi, XSS, known bad inputs,
  rate-based rule); Shield Standard by default; GuardDuty + Security Hub + CloudTrail for account-level threat
  detection and change history.

## 4. Audit Trail

`audit_event` is **append-only**: the database role used by the application has `INSERT`-only privilege on this
table (`REVOKE UPDATE, DELETE ON audit_event FROM app_role;` in the migration) — no application code path, including
Corporate Admin, can alter or delete an audit row. Every settlement transition, approval decision, bank-account
change, royalty-rule change, payment event, and authentication event (login, logout, failed login, role change) is
recorded with: timestamp, user, role, action, object type/id, old value, new value, IP, correlation ID, result.

## 5. Critical Financial Controls (hard invariants)

Enforced in code, not just policy — see `services/api/src/modules/settlement` and `services/api/src/modules/payment`:

1. No transfer without an `FINANCE_APPROVED` (and, above threshold, manager/admin-approved) settlement.
2. No transfer to a bank account whose `verification_status != VERIFIED` or `status != ACTIVE`.
3. No duplicate financial action — idempotency keys + unique constraints on `payment.idempotency_key` and
   `webhook_event(provider, event_id)`.
4. Settlement/royalty amounts are **always** recalculated server-side from `revenue_transaction` and the pinned
   `royalty_rule_version`; the API rejects any client-supplied amount field on settlement creation.
5. Plaid access tokens and Stripe secret keys never leave the backend; the browser only ever receives a Plaid
   `link_token` (single-use, short-lived) and Stripe publishable-key-scoped operations.
6. Franchise-scoped roles cannot query or mutate another franchise's rows (SQL-level scoping, see above).
7. `audit_event` is insert-only at the DB grant level.
8. `royalty_rule` changes always create a new `royalty_rule_version` row; historical settlements reference the
   version they were computed with (`settlement.royalty_rule_version`), so past settlements are reproducible even
   after rules change.
9. Failed payouts are surfaced to `MANUAL_REVIEW` / `exceptions`, never auto-retried silently — a retry requires a
   human action that mints a new idempotency key.
