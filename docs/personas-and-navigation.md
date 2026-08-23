# User Personas, Permissions Matrix, Page Inventory & Navigation

## 1. Personas

| Role (Cognito group) | Summary |
|---|---|
| `FRANCHISE_OWNER` | Owns/operates a franchise location. Reviews and approves their own settlements, manages their bank account. |
| `FRANCHISE_MANAGER` | Operates day-to-day at a franchise. Read-mostly; no financial or bank authority. |
| `FINANCE_ANALYST` | Corporate finance. Reviews settlement math, reconciliation, exceptions. Cannot give final approval. |
| `FINANCE_APPROVER` | Corporate finance. Gives financial approval, releases payments, manages holds. |
| `FINANCE_MANAGER` | Second-level approver for higher settlement thresholds. |
| `CORPORATE_ADMIN` | Configures franchises, users, royalty/approval rules, integrations, system config. |
| `AUDITOR` | Read-only across settlements, payments, approvals, audit logs, reports. |

## 2. Permissions Matrix

| Capability | Franchise Owner | Franchise Manager | Finance Analyst | Finance Approver | Finance Manager | Corporate Admin | Auditor |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| View own franchise dashboard/revenue | ✅ | ✅ | ✅ (all) | ✅ (all) | ✅ (all) | ✅ (all) | ✅ (all, RO) |
| View other franchises | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Connect / change bank account | ✅ (request) | ❌ | ❌ | ❌ | ❌ | ✅ (approve) | ❌ |
| Approve bank account change | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | ❌ |
| Approve settlement (franchise step) | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Dispute / request adjustment | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Review settlement calculation | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ (RO) |
| Finance-approve settlement | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | ❌ |
| Approve above high threshold | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ |
| Initiate / release payment | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | ❌ |
| Modify royalty rules | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ |
| Modify approval thresholds | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ |
| Manage users/roles | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ |
| View audit log | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Modify audit log | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ (nobody can) |
| Download reports/statements | ✅ (own) | ✅ (own) | ✅ | ✅ | ✅ | ✅ | ✅ |

**Maker-checker rule enforced server-side:** the user who *created or last modified* a settlement (system-generated
settlements have no human maker) can never be the same user who provides `FINANCE_APPROVED`. A franchise owner can
never also be the finance approver of their own settlement — role membership alone already prevents this, and it is
additionally checked per-settlement in `services/api/src/modules/approval/approvalService.ts`.

## 3. Page Inventory

| Section | Pages | Primary roles |
|---|---|---|
| Overview | Dashboard (role-aware: Executive vs Franchise Owner view) | All |
| Financials | Revenue, Settlements (list + detail), Payments, Reconciliation | Finance*, Admin, Owner (scoped) |
| Operations | Students, Players, Classes, Tournaments | Owner, Manager, Finance, Admin |
| Banking | Bank Accounts | Owner, Admin, Finance Approver |
| Insights | Analytics, Reports | All (scoped) |
| Workflow | Approvals, Exceptions | Finance*, Admin |
| Administration | Franchises, Users & Roles, Royalty Rules, Approval Rules, Integrations, Audit Logs, Configuration | Corporate Admin (Audit Logs also Auditor) |

## 4. Navigation Model

```
Overview
  Dashboard
Financials
  Revenue
  Settlements
    Settlement Detail
  Payments
  Reconciliation
Operations
  Students
  Players
  Classes
  Tournaments
Banking
  Bank Accounts
Insights
  Analytics
  Reports
Workflow
  Approvals
  Exceptions
Administration
  Franchises
  Users & Roles
  Royalty Rules
  Approval Rules
  Integrations
  Audit Logs
  Configuration
```

Navigation items are filtered client-side by role for UX, and every route/API call is authorized server-side
regardless of what the client renders (see `docs/security-model.md`).
