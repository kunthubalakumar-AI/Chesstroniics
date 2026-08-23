-- Chesstronics Franchise Financial Settlement & Analytics Platform
-- Initial schema. Target: Aurora PostgreSQL Serverless v2 (PostgreSQL 15+).
-- All monetary values use numeric(14,2) to avoid floating point drift.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- Identity & RBAC
-- ============================================================================

CREATE TABLE app_user (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    cognito_sub         text UNIQUE,               -- null for local mock-auth users until first login
    email               text UNIQUE NOT NULL,
    full_name           text NOT NULL,
    status              text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DISABLED','LOCKED')),
    mfa_enabled         boolean NOT NULL DEFAULT false,
    failed_login_count  integer NOT NULL DEFAULT 0,
    locked_until        timestamptz,
    last_login_at       timestamptz,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

-- Local/dev password auth store, mirroring what Cognito manages in production. Never queried by
-- anything except the mock-Cognito login handler (modules/auth); production deployments set
-- AUTH_PROVIDER=cognito and this table stays empty.
CREATE TABLE auth_credential (
    user_id             uuid PRIMARY KEY REFERENCES app_user(id),
    password_hash       text NOT NULL,
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE role (
    code                text PRIMARY KEY,          -- e.g. FRANCHISE_OWNER
    name                text NOT NULL,
    description         text
);

CREATE TABLE franchise (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name                text NOT NULL,
    territory           text,
    status              text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ONBOARDING','SUSPENDED','CLOSED')),
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE franchise_location (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    franchise_id        uuid NOT NULL REFERENCES franchise(id),
    name                text NOT NULL,
    address_line1       text,
    city                text,
    state               text,
    postal_code         text,
    timezone            text NOT NULL DEFAULT 'America/New_York',
    status              text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
    created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE franchise_owner (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    franchise_id        uuid NOT NULL REFERENCES franchise(id),
    user_id             uuid NOT NULL REFERENCES app_user(id),
    ownership_pct       numeric(5,2) NOT NULL DEFAULT 100.00,
    created_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (franchise_id, user_id)
);

-- user_role optionally scopes a user to a single franchise (NULL franchise_id = global scope,
-- valid for Finance/Admin/Auditor roles; RBAC layer additionally enforces which roles may be global).
CREATE TABLE user_role (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             uuid NOT NULL REFERENCES app_user(id),
    role_code           text NOT NULL REFERENCES role(code),
    franchise_id        uuid REFERENCES franchise(id),
    created_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, role_code, franchise_id)
);
CREATE INDEX idx_user_role_user ON user_role(user_id);

-- ============================================================================
-- Operational entities
-- ============================================================================

CREATE TABLE student (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    location_id         uuid NOT NULL REFERENCES franchise_location(id),
    first_name          text NOT NULL,
    last_name           text NOT NULL,
    parent_email        text,
    status              text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE','CHURNED')),
    enrolled_at         date NOT NULL,
    created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_student_location ON student(location_id);

CREATE TABLE player (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    location_id         uuid NOT NULL REFERENCES franchise_location(id),
    first_name          text NOT NULL,
    last_name           text NOT NULL,
    rating              integer,
    status              text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
    registered_at       date NOT NULL,
    created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_player_location ON player(location_id);

CREATE TABLE program (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    location_id         uuid NOT NULL REFERENCES franchise_location(id),
    name                text NOT NULL,
    category            text NOT NULL,
    status              text NOT NULL DEFAULT 'ACTIVE'
);

CREATE TABLE class (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    program_id          uuid NOT NULL REFERENCES program(id),
    name                text NOT NULL,
    schedule            text,
    capacity            integer
);

CREATE TABLE tournament (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    location_id         uuid NOT NULL REFERENCES franchise_location(id),
    name                text NOT NULL,
    event_date          date NOT NULL,
    entry_fee           numeric(14,2) NOT NULL DEFAULT 0,
    status              text NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED','COMPLETED','CANCELLED'))
);
CREATE INDEX idx_tournament_location ON tournament(location_id);

CREATE TABLE registration (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id          uuid REFERENCES student(id),
    player_id           uuid REFERENCES player(id),
    class_id            uuid REFERENCES class(id),
    tournament_id       uuid REFERENCES tournament(id),
    registered_at       timestamptz NOT NULL DEFAULT now(),
    CHECK (student_id IS NOT NULL OR player_id IS NOT NULL)
);

-- ============================================================================
-- Revenue
-- ============================================================================

CREATE TABLE revenue_category (
    code                text PRIMARY KEY,
    name                text NOT NULL
);

CREATE TABLE revenue_transaction (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    franchise_id        uuid NOT NULL REFERENCES franchise(id),
    location_id         uuid NOT NULL REFERENCES franchise_location(id),
    transaction_date    date NOT NULL,
    student_id          uuid REFERENCES student(id),
    player_id           uuid REFERENCES player(id),
    customer_name       text,
    program_id          uuid REFERENCES program(id),
    class_id            uuid REFERENCES class(id),
    tournament_id       uuid REFERENCES tournament(id),
    category_code       text NOT NULL REFERENCES revenue_category(code),
    gross_amount        numeric(14,2) NOT NULL,
    discount_amount     numeric(14,2) NOT NULL DEFAULT 0,
    refund_amount       numeric(14,2) NOT NULL DEFAULT 0,
    tax_amount          numeric(14,2) NOT NULL DEFAULT 0,
    processing_fee      numeric(14,2) NOT NULL DEFAULT 0,
    net_amount          numeric(14,2) NOT NULL,
    payment_source      text,
    transaction_ref     text,
    settlement_status    text NOT NULL DEFAULT 'UNSETTLED' CHECK (settlement_status IN ('UNSETTLED','SETTLED','EXCLUDED')),
    settlement_id       uuid,
    created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_revenue_franchise_date ON revenue_transaction(franchise_id, transaction_date);
CREATE INDEX idx_revenue_settlement ON revenue_transaction(settlement_id);
CREATE INDEX idx_revenue_dedup ON revenue_transaction(franchise_id, transaction_ref);

CREATE TABLE refund (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    revenue_transaction_id uuid NOT NULL REFERENCES revenue_transaction(id),
    amount              numeric(14,2) NOT NULL,
    reason              text,
    created_at          timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- Banking (Plaid) — masked data only
-- ============================================================================

CREATE TABLE bank_account (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    franchise_id        uuid NOT NULL REFERENCES franchise(id),
    institution_name    text NOT NULL,
    account_mask        text NOT NULL,             -- last 4 digits only
    account_type        text NOT NULL,
    verification_status text NOT NULL DEFAULT 'PENDING_VERIFICATION'
                            CHECK (verification_status IN ('PENDING_VERIFICATION','VERIFIED','VERIFICATION_FAILED','REAUTH_REQUIRED')),
    status              text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACTIVE','INACTIVE','SUSPENDED')),
    connected_at        timestamptz NOT NULL DEFAULT now(),
    last_validated_at   timestamptz,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_bank_account_franchise ON bank_account(franchise_id);

CREATE TABLE plaid_connection (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    bank_account_id     uuid NOT NULL REFERENCES bank_account(id),
    plaid_item_id       text NOT NULL,
    -- plaid access_token is NEVER stored here — it lives only in AWS Secrets Manager,
    -- referenced by this secret_ref pointer.
    secret_ref          text NOT NULL,
    processor_token_ref text,                       -- Stripe processor token secret pointer
    created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bank_account_change_request (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    franchise_id        uuid NOT NULL REFERENCES franchise(id),
    requested_by        uuid NOT NULL REFERENCES app_user(id),
    new_bank_account_id uuid NOT NULL REFERENCES bank_account(id),
    status              text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
    approved_by         uuid REFERENCES app_user(id),
    approved_at         timestamptz,
    created_at          timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- Stripe Connect
-- ============================================================================

CREATE TABLE stripe_connected_account (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    franchise_id        uuid NOT NULL UNIQUE REFERENCES franchise(id),
    stripe_account_id   text NOT NULL UNIQUE,
    onboarding_status   text NOT NULL DEFAULT 'INCOMPLETE' CHECK (onboarding_status IN ('INCOMPLETE','PENDING','COMPLETE','RESTRICTED')),
    payouts_enabled     boolean NOT NULL DEFAULT false,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- Royalty Engine (versioned)
-- ============================================================================

CREATE TABLE royalty_rule (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    franchise_id        uuid REFERENCES franchise(id),  -- NULL = default corporate-wide rule
    location_id         uuid REFERENCES franchise_location(id),
    name                text NOT NULL,
    created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE royalty_rule_version (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    royalty_rule_id     uuid NOT NULL REFERENCES royalty_rule(id),
    version             integer NOT NULL,
    royalty_percentage  numeric(6,4) NOT NULL DEFAULT 0,     -- e.g. 0.1000 = 10%
    min_royalty         numeric(14,2) NOT NULL DEFAULT 0,
    fixed_royalty        numeric(14,2),
    category_overrides  jsonb NOT NULL DEFAULT '{}',          -- { CHESS_TOURNAMENTS: 0.08, ... }
    processing_fee_pct  numeric(6,4) NOT NULL DEFAULT 0,
    marketing_fee_pct   numeric(6,4) NOT NULL DEFAULT 0,
    promo_waiver        boolean NOT NULL DEFAULT false,
    effective_date      date NOT NULL,
    expiration_date     date,
    created_by          uuid NOT NULL REFERENCES app_user(id),
    created_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (royalty_rule_id, version)
);
CREATE INDEX idx_royalty_version_dates ON royalty_rule_version(royalty_rule_id, effective_date);

-- ============================================================================
-- Settlement
-- ============================================================================

CREATE TABLE settlement (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    settlement_number       text NOT NULL UNIQUE,   -- e.g. SET-2026-000123
    franchise_id            uuid NOT NULL REFERENCES franchise(id),
    location_id             uuid NOT NULL REFERENCES franchise_location(id),
    period_start            date NOT NULL,
    period_end              date NOT NULL,
    gross_revenue           numeric(14,2) NOT NULL DEFAULT 0,
    eligible_revenue        numeric(14,2) NOT NULL DEFAULT 0,
    refund_amount           numeric(14,2) NOT NULL DEFAULT 0,
    discount_amount         numeric(14,2) NOT NULL DEFAULT 0,
    processing_fee          numeric(14,2) NOT NULL DEFAULT 0,
    royalty_rate            numeric(6,4) NOT NULL DEFAULT 0,
    royalty_amount          numeric(14,2) NOT NULL DEFAULT 0,
    marketing_fee           numeric(14,2) NOT NULL DEFAULT 0,
    adjustment_amount       numeric(14,2) NOT NULL DEFAULT 0,
    net_settlement          numeric(14,2) NOT NULL DEFAULT 0,
    currency                text NOT NULL DEFAULT 'USD',
    bank_account_id         uuid REFERENCES bank_account(id),
    royalty_rule_version_id uuid REFERENCES royalty_rule_version(id),
    status                  text NOT NULL DEFAULT 'DRAFT',
    generated_at            timestamptz,
    franchise_approved_at   timestamptz,
    finance_approved_at     timestamptz,
    payment_initiated_at    timestamptz,
    paid_at                 timestamptz,
    created_by              uuid REFERENCES app_user(id),  -- NULL = system/batch generated
    updated_by              uuid REFERENCES app_user(id),
    version                 integer NOT NULL DEFAULT 1,
    created_at               timestamptz NOT NULL DEFAULT now(),
    updated_at               timestamptz NOT NULL DEFAULT now(),
    UNIQUE (franchise_id, period_start, period_end)
);
CREATE INDEX idx_settlement_franchise ON settlement(franchise_id);
CREATE INDEX idx_settlement_status ON settlement(status);

ALTER TABLE revenue_transaction
    ADD CONSTRAINT fk_revenue_settlement FOREIGN KEY (settlement_id) REFERENCES settlement(id);

CREATE TABLE settlement_line_item (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    settlement_id       uuid NOT NULL REFERENCES settlement(id),
    category_code       text NOT NULL REFERENCES revenue_category(code),
    gross_amount        numeric(14,2) NOT NULL DEFAULT 0,
    refund_amount       numeric(14,2) NOT NULL DEFAULT 0,
    discount_amount     numeric(14,2) NOT NULL DEFAULT 0,
    net_amount          numeric(14,2) NOT NULL DEFAULT 0,
    UNIQUE (settlement_id, category_code)
);

CREATE TABLE settlement_adjustment (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    settlement_id       uuid NOT NULL REFERENCES settlement(id),
    type                text NOT NULL CHECK (type IN ('CREDIT','MANUAL_ADJUSTMENT','PROCESSING_FEE','DISPUTE_ADJUSTMENT')),
    amount              numeric(14,2) NOT NULL,
    reason              text,
    requested_by        uuid REFERENCES app_user(id),
    approved_by         uuid REFERENCES app_user(id),
    status              text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
    created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE dispute (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    settlement_id       uuid NOT NULL REFERENCES settlement(id),
    raised_by           uuid NOT NULL REFERENCES app_user(id),
    reason_category     text NOT NULL,
    comments             text,
    amount_disputed     numeric(14,2),
    supporting_doc_s3_key text,
    status              text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED','WITHDRAWN')),
    created_at          timestamptz NOT NULL DEFAULT now(),
    resolved_at         timestamptz
);

-- ============================================================================
-- Approval workflow (maker-checker, configurable thresholds)
-- ============================================================================

CREATE TABLE approval_workflow (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name                text NOT NULL,
    active              boolean NOT NULL DEFAULT true
);

CREATE TABLE approval_rule (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workflow_id         uuid NOT NULL REFERENCES approval_workflow(id),
    min_amount          numeric(14,2) NOT NULL,
    max_amount          numeric(14,2),                -- NULL = unbounded
    required_roles      text[] NOT NULL,               -- ordered list, e.g. {FINANCE_APPROVER}
    description         text,
    created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE approval (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    settlement_id       uuid NOT NULL REFERENCES settlement(id),
    approval_rule_id    uuid REFERENCES approval_rule(id),
    step                text NOT NULL,   -- FRANCHISE, FINANCE_REVIEW, FINANCE_APPROVAL, FINANCE_MANAGER, CORPORATE_ADMIN
    status              text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','ON_HOLD','INFO_REQUESTED')),
    decided_by          uuid REFERENCES app_user(id),
    decided_at          timestamptz,
    comments            text,
    created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_approval_settlement ON approval(settlement_id);

-- ============================================================================
-- Payments
-- ============================================================================

CREATE TABLE payment (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    settlement_id       uuid NOT NULL REFERENCES settlement(id),
    franchise_id        uuid NOT NULL REFERENCES franchise(id),
    amount              numeric(14,2) NOT NULL,
    destination_bank_account_id uuid NOT NULL REFERENCES bank_account(id),
    stripe_transfer_id  text,
    stripe_payout_id    text,
    status              text NOT NULL DEFAULT 'READY',
    idempotency_key     text NOT NULL UNIQUE,
    initiated_at        timestamptz,
    expected_date        date,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_payment_settlement ON payment(settlement_id);

CREATE TABLE payment_event (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id          uuid NOT NULL REFERENCES payment(id),
    event_type          text NOT NULL,        -- payout.created / payout.updated / payout.paid / payout.failed
    payload             jsonb,
    occurred_at         timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- Reporting, Notifications, Batch, Webhooks
-- ============================================================================

CREATE TABLE report (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    franchise_id        uuid REFERENCES franchise(id),
    report_type         text NOT NULL,   -- DAILY_FINANCIAL, STUDENT_ANALYTICS, TOURNAMENT_ANALYTICS, REVENUE_ANALYTICS
    format               text NOT NULL CHECK (format IN ('PDF','CSV','XLSX','JSON')),
    period_start        date,
    period_end          date,
    s3_key               text,
    generated_at         timestamptz NOT NULL DEFAULT now(),
    expires_at           timestamptz
);

CREATE TABLE notification (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             uuid REFERENCES app_user(id),
    template             text NOT NULL,
    recipient            text NOT NULL,
    subject               text,
    status                text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','SENT','FAILED')),
    metadata              jsonb,
    created_at            timestamptz NOT NULL DEFAULT now(),
    sent_at               timestamptz
);

CREATE TABLE batch_run (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    run_date            date NOT NULL,
    status              text NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING','SUCCEEDED','FAILED','PARTIAL')),
    steps_completed      text[] NOT NULL DEFAULT '{}',
    error                text,
    started_at           timestamptz NOT NULL DEFAULT now(),
    finished_at          timestamptz,
    UNIQUE (run_date)
);

CREATE TABLE webhook_event (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    provider              text NOT NULL CHECK (provider IN ('STRIPE','PLAID')),
    event_id              text NOT NULL,
    event_type             text NOT NULL,
    received_at            timestamptz NOT NULL DEFAULT now(),
    processing_status      text NOT NULL DEFAULT 'RECEIVED' CHECK (processing_status IN ('RECEIVED','PROCESSING','PROCESSED','FAILED')),
    processed_at            timestamptz,
    retry_count              integer NOT NULL DEFAULT 0,
    payload_hash              text NOT NULL,
    correlation_id             text,
    UNIQUE (provider, event_id)
);

-- ============================================================================
-- Exceptions
-- ============================================================================

CREATE TABLE exception_case (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    type                 text NOT NULL,
    priority              text NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
    status                text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_PROGRESS','RESOLVED','WONT_FIX')),
    franchise_id           uuid REFERENCES franchise(id),
    related_object_type    text,
    related_object_id      uuid,
    owner_user_id           uuid REFERENCES app_user(id),
    description             text,
    resolution_notes        text,
    created_at              timestamptz NOT NULL DEFAULT now(),
    resolved_at              timestamptz
);
CREATE INDEX idx_exception_status ON exception_case(status);

-- ============================================================================
-- Audit (append-only)
-- ============================================================================

CREATE TABLE audit_event (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "timestamp"         timestamptz NOT NULL DEFAULT now(),
    user_id             uuid REFERENCES app_user(id),
    user_email           text,
    role                  text,
    action                text NOT NULL,
    object_type            text NOT NULL,
    object_id               text,
    old_value                jsonb,
    new_value                jsonb,
    ip                        text,
    correlation_id             text,
    result                     text NOT NULL DEFAULT 'SUCCESS' CHECK (result IN ('SUCCESS','FAILURE'))
);
CREATE INDEX idx_audit_object ON audit_event(object_type, object_id);
CREATE INDEX idx_audit_timestamp ON audit_event("timestamp");

-- Application role used by the API must never be able to UPDATE or DELETE audit rows.
-- In production this is a dedicated least-privilege IAM-authenticated DB role; for local/dev
-- Postgres this statement documents the intended grant and is safe to run idempotently.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'chesstronics_app') THEN
        REVOKE UPDATE, DELETE ON audit_event FROM chesstronics_app;
        GRANT INSERT, SELECT ON audit_event TO chesstronics_app;
    END IF;
END $$;

-- ============================================================================
-- System configuration (Administration > Configuration)
-- ============================================================================

CREATE TABLE system_config (
    key                 text PRIMARY KEY,
    value               jsonb NOT NULL,
    updated_by          uuid REFERENCES app_user(id),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- Seed reference data: roles + revenue categories
-- ============================================================================

INSERT INTO role (code, name, description) VALUES
    ('FRANCHISE_OWNER', 'Franchise Owner', 'Owns and operates a franchise location'),
    ('FRANCHISE_MANAGER', 'Franchise Manager', 'Operational management at a franchise'),
    ('FINANCE_ANALYST', 'Finance Analyst', 'Reviews settlements and reconciliation'),
    ('FINANCE_APPROVER', 'Finance Approver', 'Approves settlements and releases payments'),
    ('FINANCE_MANAGER', 'Finance Manager', 'Second-level settlement approval'),
    ('CORPORATE_ADMIN', 'Corporate Administrator', 'Configures the platform'),
    ('AUDITOR', 'Auditor', 'Read-only oversight');

INSERT INTO revenue_category (code, name) VALUES
    ('CHESS_CLASSES', 'Chess Classes'),
    ('ROBOTICS_CLASSES', 'Robotics Classes'),
    ('CHESS_TOURNAMENTS', 'Chess Tournaments'),
    ('ROBOTICS_COMPETITIONS', 'Robotics Competitions'),
    ('CAMPS', 'Camps'),
    ('WORKSHOPS', 'Workshops'),
    ('STUDENT_REGISTRATIONS', 'Student Registrations'),
    ('PLAYER_REGISTRATIONS', 'Player Registrations'),
    ('MEMBERSHIPS', 'Memberships'),
    ('MERCHANDISE', 'Merchandise'),
    ('SPECIAL_PROGRAMS', 'Special Programs'),
    ('ADJUSTMENTS', 'Adjustments'),
    ('REFUNDS', 'Refunds'),
    ('DISCOUNTS', 'Discounts'),
    ('OTHER', 'Other Revenue');

INSERT INTO system_config (key, value) VALUES
    ('reporting_schedule', '{"time": "23:30", "timezone": "America/New_York"}'),
    ('settlement_schedule', '{"frequency": "monthly", "dayOfMonth": "last"}'),
    ('currency', '"USD"'),
    ('timezone', '"America/New_York"'),
    ('notification_preferences', '{"settlementEvents": true, "paymentEvents": true, "reportAvailable": true}');

-- Default approval workflow + threshold bands (Administration > Approval Rules). Not hard-coded in
-- application code — Corporate Admin can add/edit rows here via the API.
INSERT INTO approval_workflow (id, name, active) VALUES
    ('00000000-0000-0000-0000-000000000001', 'Standard Settlement Approval', true);

INSERT INTO approval_rule (workflow_id, min_amount, max_amount, required_roles, description) VALUES
    ('00000000-0000-0000-0000-000000000001', 0, 5000, '{FINANCE_APPROVER}', 'Under $5,000: Finance Approval'),
    ('00000000-0000-0000-0000-000000000001', 5000.01, 25000, '{FINANCE_APPROVER,FINANCE_MANAGER}', '$5,000-$25,000: Finance + Finance Manager Approval'),
    ('00000000-0000-0000-0000-000000000001', 25000.01, NULL, '{FINANCE_MANAGER,CORPORATE_ADMIN}', 'Above $25,000: Finance Manager + Corporate Administrator Approval');
