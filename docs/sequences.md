# Sequence Diagrams

## 1. Plaid Bank Account Linking

```mermaid
sequenceDiagram
    participant U as Franchise Owner (Browser)
    participant W as React SPA
    participant API as API (banking module)
    participant P as Plaid
    participant DB as Aurora

    U->>W: Click "Connect Bank Account"
    W->>API: POST /api/banking/plaid/link-token
    API->>P: /link/token/create (server-side, secret never sent to browser)
    P-->>API: link_token
    API-->>W: link_token
    W->>P: Plaid Link UI (hosted, token-based)
    P-->>W: public_token, metadata
    W->>API: POST /api/banking/plaid/exchange-token {public_token}
    API->>P: /item/public_token/exchange
    P-->>API: access_token, item_id
    API->>P: /processor/token/create (Stripe processor token)
    API->>DB: store plaid_connection (item_id, masked account, institution) — access_token in Secrets Manager only
    API-->>W: BankAccount{status: PENDING_VERIFICATION}
    P--)API: webhook: AUTH / VERIFICATION events
    API->>DB: update verification_status
    Note over API,DB: Admin/Finance reviews and calls POST /accounts/{id}/activate
    API->>DB: status -> VERIFIED / ACTIVE
    API-->>U: Email: "Bank verification successful"
```

## 2. Stripe Connect Settlement Payout

```mermaid
sequenceDiagram
    participant FA as Finance Approver
    participant API as API (payment module)
    participant S as Stripe
    participant DB as Aurora
    participant Q as SQS

    FA->>API: POST /api/payments/{settlementId}/initiate (Idempotency-Key)
    API->>DB: check payment for existing idempotency_key -> none
    API->>DB: verify settlement.status == FINANCE_APPROVED, bank ACTIVE
    API->>S: Transfer to connected account (net franchise amount)
    API->>S: Separate transfer/queue payout for royalty to corporate account
    S-->>API: transfer.id (pending)
    API->>DB: insert payment(status=INITIATED, stripe_transfer_id, idempotency_key)
    API->>DB: settlement.status -> PAYMENT_INITIATED
    S--)API: webhook payout.created
    API->>Q: enqueue webhook for async processing (fast 200 OK to Stripe first)
    Q->>API: process payout.created -> payment.status = PROCESSING
    S--)API: webhook payout.paid
    API->>Q: enqueue
    Q->>API: process payout.paid -> payment.status = PAID, settlement.status = PAID
    API->>DB: audit_event(PAYMENT_COMPLETED)
    API-->>FA: Email/notification: Payment completed
```

## 3. Nightly Batch Processing

```mermaid
sequenceDiagram
    participant EB as EventBridge Scheduler (23:30 local)
    participant SFN as Step Functions
    participant L as Lambda (batch steps)
    participant DB as Aurora
    participant S3 as S3
    participant SES as SES

    EB->>SFN: StartExecution(nightly-batch, businessDate)
    SFN->>L: Validate (source transactions consistent)
    L->>DB: check for missing/duplicate transactions -> exceptions if any
    SFN->>L: Aggregate (revenue per franchise/category)
    L->>DB: write revenue_summary rollups
    SFN->>L: Calculate (royalty engine, per current royalty_rule_version)
    L->>DB: create/refresh settlement rows (status DRAFT->GENERATED)
    SFN->>L: Reconcile (compare aggregates vs settlement)
    L->>DB: flag reconciliation exceptions
    SFN->>L: Generate Reports (PDF/CSV/XLSX)
    L->>S3: put report objects (KMS-encrypted)
    SFN->>L: Deliver Reports
    L->>SES: send "Daily Franchise Report" emails
    SFN->>L: Update Audit
    L->>DB: audit_event(BATCH_COMPLETED) + batch_run row
    SFN->>L: Notify
    L->>SES: settlement generated / awaiting approval emails
    SFN-->>EB: execution SUCCEEDED (or FAILED -> CloudWatch alarm -> SNS)
```

## 4. Franchise Approval → Finance Approval → Payment (end-to-end)

```mermaid
sequenceDiagram
    actor Owner as Franchise Owner
    actor FA as Finance Approver
    participant API
    participant DB

    Note over API,DB: Nightly batch created Settlement (GENERATED -> PENDING_REVIEW)
    API-)Owner: Email: settlement awaiting approval
    Owner->>API: POST /settlements/{id}/approve
    API->>DB: assert actor != settlement.created_by
    API->>DB: status -> FRANCHISE_APPROVED, audit_event
    API-)FA: Notification: ready for finance review
    FA->>API: POST /approvals/{id}/decision {approve}
    API->>DB: check approval_rule threshold band for amount
    alt amount requires Finance Manager too
        API-)FA: escalate to Finance Manager
    end
    API->>DB: status -> FINANCE_APPROVED -> READY_FOR_PAYMENT
    API-)FA: enabled: Initiate Payment
```
