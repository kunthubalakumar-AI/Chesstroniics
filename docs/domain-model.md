# Domain / Data Model

Implemented as PostgreSQL DDL in `services/api/src/db/migrations/0001_init.sql` (Aurora PostgreSQL Serverless v2
compatible). All monetary columns are `numeric(14,2)`; all tables use `uuid` primary keys and `created_at` /
`updated_at` timestamps.

## Entity Relationship Diagram

```mermaid
erDiagram
    USER ||--o{ USER_ROLE : has
    ROLE ||--o{ USER_ROLE : grants
    USER }o--o{ FRANCHISE : "assigned to"
    FRANCHISE ||--o{ FRANCHISE_LOCATION : has
    FRANCHISE ||--o{ FRANCHISE_OWNER : owned_by
    FRANCHISE_LOCATION ||--o{ STUDENT : enrolls
    FRANCHISE_LOCATION ||--o{ PLAYER : registers
    FRANCHISE_LOCATION ||--o{ PROGRAM : offers
    PROGRAM ||--o{ CLASS : contains
    FRANCHISE_LOCATION ||--o{ TOURNAMENT : hosts
    STUDENT ||--o{ REGISTRATION : makes
    PLAYER ||--o{ REGISTRATION : makes
    REGISTRATION ||--o{ REVENUE_TRANSACTION : generates
    REVENUE_TRANSACTION }o--|| REVENUE_CATEGORY : categorized_as
    REVENUE_TRANSACTION ||--o{ REFUND : may_have
    FRANCHISE ||--o{ BANK_ACCOUNT : owns
    BANK_ACCOUNT ||--o| PLAID_CONNECTION : linked_via
    FRANCHISE ||--o| STRIPE_CONNECTED_ACCOUNT : has
    ROYALTY_RULE ||--o{ ROYALTY_RULE_VERSION : versioned_by
    FRANCHISE ||--o{ SETTLEMENT : receives
    SETTLEMENT ||--o{ SETTLEMENT_LINE_ITEM : composed_of
    SETTLEMENT ||--o{ SETTLEMENT_ADJUSTMENT : adjusted_by
    SETTLEMENT ||--o{ APPROVAL : requires
    APPROVAL_WORKFLOW ||--o{ APPROVAL_RULE : defines
    SETTLEMENT ||--o| PAYMENT : paid_by
    PAYMENT ||--o{ PAYMENT_EVENT : logs
    SETTLEMENT ||--o{ DISPUTE : may_have
    SETTLEMENT ||--o{ REPORT : documented_by
    USER ||--o{ NOTIFICATION : receives
    BATCH_RUN ||--o{ SETTLEMENT : produces
    WEBHOOK_EVENT ||--o| PAYMENT_EVENT : triggers
    USER ||--o{ AUDIT_EVENT : performs
```

## Table Summary

| Table | Purpose | Key fields |
|---|---|---|
| `app_user` | Platform user (mirrors Cognito `sub`) | cognito_sub, email, status, mfa_enabled |
| `role`, `user_role` | RBAC | role_code, user_id, franchise_id (scoping) |
| `franchise`, `franchise_location`, `franchise_owner` | Franchise hierarchy | territory, status, owner_user_id |
| `student`, `player`, `program`, `class`, `tournament`, `registration` | Operational entities | location_id, status |
| `revenue_category` | Configurable revenue taxonomy | code, name |
| `revenue_transaction` | Every revenue event | gross_amount, discount, refund, tax, fee, net_amount, category_id, settlement_status |
| `refund` | Refund detail linked to a transaction | amount, reason |
| `bank_account`, `plaid_connection` | Franchise banking (masked only) | institution_name, mask, account_type, verification_status |
| `stripe_connected_account` | Stripe Connect mapping | stripe_account_id, onboarding_status, payouts_enabled |
| `royalty_rule`, `royalty_rule_version` | Versioned royalty configuration | percentage, min_royalty, fixed_royalty, category overrides, effective/expiry dates |
| `settlement` | One settlement per franchise per period | see `docs/state-machines.md` for full column list |
| `settlement_line_item` | Revenue-by-category breakdown per settlement | category, gross, refunds, discounts, net |
| `settlement_adjustment` | Manual credits/adjustments/disputes tied to a settlement | type, amount, reason, requested_by |
| `payment`, `payment_event` | Stripe transfer/payout tracking | stripe_transfer_id, stripe_payout_id, status, idempotency_key |
| `approval_workflow`, `approval_rule`, `approval` | Configurable maker-checker chain | threshold_min, threshold_max, required_roles, decision |
| `dispute` | Franchise-raised dispute/adjustment request | reason_category, amount_disputed, status |
| `report` | Generated report metadata + S3 pointer | report_type, format, s3_key, expires_at |
| `notification` | Outbound email log | template, recipient, status |
| `batch_run` | Nightly batch execution record | run_date, status, steps_completed, error |
| `webhook_event` | Inbound Plaid/Stripe webhook idempotency ledger | provider, event_id, event_type, processing_status, payload_hash |
| `audit_event` | Append-only audit trail (see `docs/security-model.md`) | actor, action, object_type, object_id, old_value, new_value |

Full DDL: [`services/api/src/db/migrations/0001_init.sql`](../services/api/src/db/migrations/0001_init.sql).
