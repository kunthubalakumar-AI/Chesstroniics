# State Machines

## 1. Settlement Lifecycle

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> GENERATED
    GENERATED --> PENDING_REVIEW
    PENDING_REVIEW --> FRANCHISE_APPROVED
    PENDING_REVIEW --> MANUAL_REVIEW: owner disputes / requests adjustment
    PENDING_REVIEW --> REJECTED: owner rejects
    FRANCHISE_APPROVED --> FINANCE_APPROVED
    FRANCHISE_APPROVED --> MANUAL_REVIEW: finance flags discrepancy
    FINANCE_APPROVED --> READY_FOR_PAYMENT
    READY_FOR_PAYMENT --> PAYMENT_INITIATED
    PAYMENT_INITIATED --> PROCESSING
    PROCESSING --> PAID
    PROCESSING --> PAYMENT_FAILED
    PAYMENT_FAILED --> MANUAL_REVIEW
    PAYMENT_FAILED --> READY_FOR_PAYMENT: retried with new idempotency key
    MANUAL_REVIEW --> GENERATED: recalculated
    MANUAL_REVIEW --> ON_HOLD
    ON_HOLD --> PENDING_REVIEW
    ON_HOLD --> CANCELLED
    any --> DISPUTED: franchise dispute filed
    DISPUTED --> MANUAL_REVIEW
    PAID --> [*]
    REJECTED --> [*]
    CANCELLED --> [*]
    BANK_VERIFICATION_REQUIRED --> READY_FOR_PAYMENT: bank re-verified
    READY_FOR_PAYMENT --> BANK_VERIFICATION_REQUIRED: bank account unverified/inactive
```

Enforced invariants (see `services/api/src/modules/settlement/settlementStateMachine.ts`):

- Every transition is validated against an explicit allow-list; illegal transitions throw `InvalidTransitionError`.
- Every transition writes an `audit_event` row (append-only) with old status, new status, actor, timestamp.
- `PAYMENT_INITIATED` can only be reached from `READY_FOR_PAYMENT`, and only when the destination bank account is
  `VERIFIED`/active and the settlement has a `FINANCE_APPROVED` (and, above threshold, `FINANCE_MANAGER_APPROVED`)
  approval on file.
- `PAID` can only be set by the Stripe webhook handler processing a `payout.paid` event, never by direct user action.

## 2. Approval (Maker-Checker) State Machine

```mermaid
stateDiagram-v2
    [*] --> AWAITING_FRANCHISE_APPROVAL
    AWAITING_FRANCHISE_APPROVAL --> AWAITING_FINANCE_REVIEW: franchise approves
    AWAITING_FRANCHISE_APPROVAL --> REJECTED: franchise rejects
    AWAITING_FINANCE_REVIEW --> AWAITING_FINANCE_APPROVAL: analyst validates
    AWAITING_FINANCE_REVIEW --> REJECTED: analyst rejects
    AWAITING_FINANCE_APPROVAL --> AWAITING_FINANCE_MANAGER_APPROVAL: amount in $5k-$25k band
    AWAITING_FINANCE_APPROVAL --> AWAITING_CORPORATE_ADMIN_APPROVAL: amount > $25k band (after manager)
    AWAITING_FINANCE_APPROVAL --> APPROVED: amount < $5k band, approver approves
    AWAITING_FINANCE_MANAGER_APPROVAL --> APPROVED: manager approves (mid band)
    AWAITING_FINANCE_MANAGER_APPROVAL --> AWAITING_CORPORATE_ADMIN_APPROVAL: high band
    AWAITING_CORPORATE_ADMIN_APPROVAL --> APPROVED: admin approves
    AWAITING_FINANCE_REVIEW --> ON_HOLD
    AWAITING_FINANCE_APPROVAL --> ON_HOLD
    ON_HOLD --> AWAITING_FINANCE_REVIEW
    APPROVED --> [*]
    REJECTED --> [*]
```

- Thresholds are **not hard-coded**: read from `approval_rule` (min/max amount → required role sequence),
  configurable in Administration → Approval Rules.
- The maker-checker check (`approvalService.assertNotSelfApproval`) rejects an approval decision where
  `approval.decided_by = settlement.created_by` or `= settlement.updated_by` for any state-changing update.

## 3. Payment State Machine

```mermaid
stateDiagram-v2
    [*] --> READY
    READY --> INITIATED: POST /payments/{settlementId}/initiate (idempotent)
    INITIATED --> PROCESSING: Stripe transfer created
    PROCESSING --> PAID: Stripe payout.paid webhook
    PROCESSING --> FAILED: Stripe payout.failed webhook
    FAILED --> ON_HOLD: manual investigation
    ON_HOLD --> READY: corrected + re-queued with new idempotency key
    PAID --> REVERSED: Stripe reversal / chargeback event
    PAID --> [*]
    FAILED --> [*]
```

Mapped from Stripe payout lifecycle (`pending`, `in_transit`, `paid`, `failed`, `canceled`) in
`services/api/src/integrations/stripe/statusMapping.ts`. All transitions are driven by verified webhook events
(`services/api/src/modules/webhooks`), never by direct client calls, except `INITIATED` which requires an
authenticated Finance Approver action gated on `FINANCE_APPROVED` settlement status and an idempotency key.
