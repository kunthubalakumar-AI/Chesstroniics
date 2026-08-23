# Chesstronics Franchise Financial Settlement & Analytics Platform

A production-shaped, secure web application for **Chesstronics Franchise Financial Settlement &
Analytics**, running (in production) at `analytics.chesstronics.com`. It implements the full
financial workflow:

**Revenue Collection → Revenue Reconciliation → Royalty Calculation → Franchise Owner Review/Approval
→ Settlement → Bank Transfer → Reporting → Audit**

This repository is a **working reference implementation**: a real, runnable full-stack application
(React/TypeScript frontend, Node/TypeScript backend, PostgreSQL schema, royalty and settlement
engines, maker-checker approval workflow, mock-but-swappable Plaid/Stripe integrations, AWS CDK
infrastructure, CI/CD pipeline, and tests) plus the full architecture documentation. See
[`docs/`](docs/) for the solution architecture, domain model, state machines, API specification,
integration sequence diagrams, and security model.

## Why "reference implementation" and not "deployed to AWS"

A genuine production deployment requires things only the Chesstronics organization can provide: an
AWS account, a `chesstronics.com` Route 53 hosted zone, live Plaid and Stripe credentials (with the
Stripe Connect funds-flow pattern validated against Chesstronics' actual legal/payment setup per
[`docs/architecture.md`](docs/architecture.md) §8), and a Cognito user base. None of that can be
created from inside a coding session. Every one of those integration points is isolated behind an
interface (see `services/api/src/integrations/*`) specifically so that turning mocks into a live
deployment is a configuration and credentials change — not a rewrite. `infra/README.md` documents
exactly what was verified in this environment (a full `cdk synth`, including real esbuild bundling of
the Lambda code) versus what requires a live AWS account to exercise.

## Repository Structure

```
apps/web/          React + TypeScript SPA (Vite)
services/api/       Backend (Express locally; Lambda-wrapped in prod via services/api/src/lambda.ts)
packages/shared/     Shared TypeScript domain types used by both web and api
infra/               AWS CDK (TypeScript) — dev/test/uat/prod stacks
docs/                 Architecture, domain model, state machines, API spec, sequence diagrams, security model
.github/workflows/    CI/CD pipeline
```

See [`docs/architecture.md`](docs/architecture.md) §5 for the full annotated tree.

## Quick Start (local development)

Requires Node.js 20+ and a local PostgreSQL 15+ instance.

```bash
npm install

# Point services/api at your Postgres instance
cp services/api/.env.example services/api/.env
# edit services/api/.env if your DATABASE_URL differs from the default

npm run db:migrate
npm run db:seed        # creates demo franchise, users, and a month of revenue data

npm run dev:api         # http://localhost:4000
npm run dev:web         # http://localhost:5173 (proxies /api to :4000)
```

Log in with any seeded demo user (password `ChessDemo!2026`) — see the seed script output or
[`services/api/src/db/seed.ts`](services/api/src/db/seed.ts) for the full list, e.g.:

- `owner.atlanta@chesstronics.com` — Franchise Owner
- `finance.approver@chesstronics.com` — Finance Approver
- `admin@chesstronics.com` — Corporate Administrator
- `auditor@chesstronics.com` — Auditor

To see the whole settlement lifecycle end-to-end (per §44 of the build spec — bank linking through
paid settlement), as `admin@chesstronics.com` or `finance.analyst@chesstronics.com`: go to
**Settlements → Generate Settlement**, pick the seeded franchise/location and a period covering the
seeded revenue, then walk it through Franchise approval → Approval Center → Payment Center
(the mock Stripe/Plaid adapters simulate verification and payout webhooks automatically).

### Running tests

```bash
npm run test -w services/api   # royalty engine, settlement state machine, RBAC, webhook signing, idempotency
npx tsc -b apps/web            # frontend typecheck
```

## What's implemented

| Area | Status |
|---|---|
| React/TypeScript frontend, responsive, role-aware navigation | ✅ |
| AWS backend services (Lambda-shaped Express app) | ✅ |
| Database schema (Aurora PostgreSQL-compatible) | ✅ |
| REST APIs (see [`docs/api-spec.md`](docs/api-spec.md)) | ✅ |
| Authentication (mock Cognito locally; real Cognito is a config swap) + RBAC | ✅ |
| Plaid integration abstraction (mock + real-adapter extension point) | ✅ |
| Stripe Connect integration abstraction (mock + real-adapter extension point) | ✅ |
| Settlement engine, royalty engine (versioned rules) | ✅ |
| Approval (maker-checker) workflow with configurable thresholds | ✅ |
| Payment workflow with idempotency | ✅ |
| Reporting (CSV/JSON now; PDF/XLSX hooks stubbed for pdfkit/exceljs) | ✅ |
| Nightly scheduler (Step Functions-shaped orchestrator; runnable locally via `npm run batch:run -w services/api`) | ✅ |
| Email notifications (mock SES; real adapter is a config swap) | ✅ |
| Audit logging (append-only) | ✅ |
| Reconciliation, exception workbench | ✅ |
| AWS infrastructure as code (CDK) | ✅ (see `infra/README.md` for what's been verified) |
| CI/CD pipeline | ✅ (`.github/workflows/ci.yml`) |
| Unit tests | ✅ |
| Integration tests | Partial — see `infra` CI job; a full Postman/Playwright suite against a deployed environment is the natural next step |
| API documentation, architecture/data-flow/sequence diagrams, security architecture | ✅ (`docs/`) |
| Deployment instructions | ✅ (`infra/README.md`) |

## Critical financial controls

Implemented and unit-tested (see `services/api/test/`): all settlement/royalty amounts are computed
server-side only; the settlement state machine rejects illegal transitions; a settlement's
creator/last-modifier can never also give its finance approval (maker-checker); payments require an
`Idempotency-Key` and are backed by a unique DB constraint; webhooks are signature-verified and
idempotent via a `webhook_event` ledger; royalty rules are versioned and never mutated in place; the
`audit_event` table is insert-only at the database grant level. Full list:
[`docs/security-model.md`](docs/security-model.md) §5.
