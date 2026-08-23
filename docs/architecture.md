# Chesstronics Franchise Financial Settlement & Analytics Platform — Solution Architecture

## 1. Overview

Chesstronics is a serverless-first, financial-grade platform running at `analytics.chesstronics.com`. It automates
the full franchise financial lifecycle:

```
Revenue Collection → Reconciliation → Royalty Calculation → Franchise Approval → Finance Approval →
Settlement → Bank Transfer (Stripe Connect) → Reporting → Audit
```

This repository contains a **working reference implementation** of that platform:

- a production-shaped **React/TypeScript** frontend,
- a **Node.js/TypeScript** backend organized as independently deployable services (runnable as a local Express
  server for development, and wrapped for AWS Lambda behind API Gateway in production),
- a **PostgreSQL** schema compatible with **Aurora PostgreSQL Serverless v2**,
- a **Royalty Engine** and **Settlement Engine** implementing the versioned, server-side financial calculations,
- a **maker-checker approval workflow** and **payment workflow** with idempotency,
- **mock Plaid and Stripe Connect clients** used for local development and automated tests, built behind the same
  interface that a production adapter (using real API keys from AWS Secrets Manager) implements,
- **AWS CDK (TypeScript)** infrastructure-as-code describing the target production topology,
- CI pipeline definition, unit/integration tests, and full API/architecture documentation.

Real deployment requires the customer to provision an AWS account, a Cognito user pool, a domain/ACM certificate,
and live Plaid/Stripe credentials — those cannot be created from inside this coding session. Every integration
point is isolated behind an interface so that swapping mocks for live credentials is a configuration change, not a
rewrite.

## 2. Logical Layers

```mermaid
flowchart TB
    subgraph Engagement["Engagement Layer"]
        A[React SPA] --> B[CloudFront + WAF]
        B --> C[Cognito Hosted UI / JWT]
    end

    subgraph Business["Business Services Layer"]
        D[Revenue Service]
        E[Royalty Service]
        F[Settlement Service]
        G[Approval Service]
        H[Payment Service]
        I[Reporting Service]
    end

    subgraph Integration["Integration Layer"]
        J[Plaid Adapter]
        K[Stripe Adapter]
        L[SES Adapter]
        M[Future: QuickBooks/Xero/CRM/Tax]
    end

    subgraph Data["Data & Governance Layer"]
        N[(Aurora PostgreSQL Serverless v2)]
        O[(DynamoDB - idempotency/events)]
        P[(S3 - reports/statements)]
        Q[Audit Log - append only]
        R[CloudWatch / X-Ray / GuardDuty / Security Hub]
    end

    Engagement --> Business
    Business --> Integration
    Business --> Data
    Integration --> Data
```

## 3. AWS Production Topology

```mermaid
flowchart LR
    R53[Route 53<br/>analytics.chesstronics.com] --> CF[CloudFront<br/>HTTPS only]
    CF -->|/* static| S3F[S3 Private Bucket<br/>React SPA<br/>OAC]
    CF -->|/api/*| WAF[AWS WAF]
    WAF --> APIGW[API Gateway<br/>REGIONAL + Cognito JWT Authorizer]
    APIGW --> LAMBDA[Lambda Services:<br/>user, franchise, revenue, settlement,<br/>royalty, approval, payment, plaid,<br/>stripe, reporting, notification, audit]
    LAMBDA --> AURORA[(Aurora PostgreSQL<br/>Serverless v2)]
    LAMBDA --> DDB[(DynamoDB<br/>idempotency + webhook events)]
    LAMBDA --> S3R[(S3<br/>Reports/Statements, KMS-encrypted)]
    LAMBDA --> SM[Secrets Manager<br/>Plaid/Stripe/DB creds]
    LAMBDA --> KMS[AWS KMS]
    LAMBDA --> SQS[SQS<br/>async webhook/report jobs]
    SQS --> LAMBDA
    EBSCHED[EventBridge Scheduler<br/>23:30 business TZ] --> SFN[Step Functions<br/>Nightly Batch]
    SFN --> LAMBDA
    LAMBDA --> SES[Amazon SES]
    STRIPE[Stripe] -- webhooks --> APIGW
    PLAID[Plaid] -- webhooks --> APIGW
    COGNITO[Amazon Cognito] --- APIGW
    CW[CloudWatch + X-Ray] -.observes.- LAMBDA
    GD[GuardDuty / Security Hub / CloudTrail] -.governs.- AURORA
```

## 4. Recommended AWS Services (mapped to this repo)

| Concern | AWS Service | Repo mapping |
|---|---|---|
| DNS / TLS | Route 53, ACM | `infra/lib/edge-stack.ts` |
| CDN / SPA hosting | CloudFront, S3 (OAC) | `infra/lib/edge-stack.ts`, `apps/web` |
| Identity | Cognito (User Pool + Groups = roles) | `infra/lib/identity-stack.ts`, `services/api/src/modules/auth` |
| API | API Gateway (HTTP API) + Cognito JWT Authorizer | `infra/lib/api-stack.ts` |
| Compute | Lambda (per-service handlers via `serverless-http` wrapping the same Express routers used locally) | `services/api/src/modules/*` |
| Workflow | Step Functions, EventBridge Scheduler | `infra/lib/workflow-stack.ts`, `services/api/src/batch` |
| Messaging | SQS (webhook/report queues), SNS (alerts) | `infra/lib/messaging-stack.ts` |
| OLTP data | Aurora PostgreSQL Serverless v2 | `infra/lib/data-stack.ts`, `services/api/src/db/migrations` |
| Idempotency/event store | DynamoDB | `infra/lib/data-stack.ts`, `services/api/src/modules/webhooks` |
| Reports/documents | S3 + KMS | `infra/lib/data-stack.ts`, `services/api/src/modules/reporting` |
| Email | SES | `services/api/src/modules/notification` |
| Secrets | Secrets Manager | `services/api/src/config/secrets.ts` |
| Encryption | KMS | all data stores, CMK per environment |
| Observability | CloudWatch, X-Ray | `services/api/src/lib/observability.ts` |
| Perimeter security | WAF, Shield, GuardDuty, Security Hub, CloudTrail | `infra/lib/security-stack.ts` |

## 5. Repository Structure

```
Chesstroniics/
├── apps/
│   └── web/                     React + TypeScript SPA (Vite)
├── services/
│   └── api/                     Backend services (Express locally, Lambda-wrapped in prod)
│       ├── src/
│       │   ├── modules/         auth, franchise, revenue, royalty, settlement,
│       │   │                    approval, payment, banking(plaid), stripe,
│       │   │                    reporting, notification, audit, reconciliation,
│       │   │                    exceptions, webhooks
│       │   ├── batch/           nightly processing orchestrator (Step Functions logic)
│       │   ├── db/              schema, migrations, seed data
│       │   ├── integrations/    Plaid + Stripe + SES adapters (mock + real)
│       │   ├── lib/             rbac, audit, idempotency, observability, errors
│       │   └── server.ts        local Express entrypoint
│       └── test/                unit + integration tests
├── packages/
│   └── shared/                  Shared TypeScript domain types/DTOs used by web + api
├── infra/                       AWS CDK (TypeScript) — dev/test/uat/prod stacks
├── docs/                        Architecture, data model, state machines, API spec,
│                                 sequence diagrams, security model (this folder)
├── .github/workflows/           CI/CD pipeline
└── README.md
```

## 6. Environments

`dev`, `test`, `uat`, `prod` are separate CDK stacks (`infra/bin/app.ts`) each with isolated API Gateway stage,
Aurora cluster (or Aurora Serverless min ACU=0 for dev), S3 buckets, Cognito user pool, Secrets Manager secrets, and
CloudWatch log groups. No secret or data resource is shared across environments. See `infra/README.md`.

## 7. Build Sequence Status

This implementation follows the prompt's 9-phase build sequence. Status of each phase in this repo:

| Phase | Status |
|---|---|
| 1. Foundation (auth, RBAC, franchise mgmt, admin console) | Implemented |
| 2. Revenue (ingestion, dashboard, analytics) | Implemented |
| 3. Banking (Plaid onboarding, verification, change approval) | Implemented (mock Plaid adapter) |
| 4. Settlement (royalty engine, settlement calc, statements) | Implemented |
| 5. Approval (franchise + finance maker-checker) | Implemented |
| 6. Payments (Stripe Connect, payouts, webhooks, reconciliation) | Implemented (mock Stripe adapter) |
| 7. Reporting (nightly reports, SES, exports) | Implemented (CSV/JSON now; PDF/XLSX hooks stubbed) |
| 8. Analytics (retention, participation, trends) | Implemented (core metrics) |
| 9. Production hardening (WAF, monitoring, security testing, DR, runbooks) | IaC + docs provided; requires live AWS account to execute |
