# API Specification (summary)

Base URL: `https://analytics.chesstronics.com/api` (prod). All endpoints require `Authorization: Bearer <Cognito JWT>`
except `/webhooks/*` (signature-verified instead) and `/auth/*`. Full OpenAPI-style route definitions live next to
each Express router in `services/api/src/modules/*/routes.ts`; this document is the human-readable contract.

## Auth
| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | /api/auth/login | public | local-dev mock of Cognito login; issues JWT |
| POST | /api/auth/refresh | authenticated | refresh session |
| GET | /api/auth/me | authenticated | current user + roles + franchise scope |

## Franchise
| Method | Path | Roles |
|---|---|---|
| GET | /api/franchises | Finance*, Admin, Auditor (all); Owner/Manager (own only) |
| GET | /api/franchises/{id} | scoped |
| GET | /api/franchises/{id}/dashboard | scoped |
| POST | /api/franchises | Corporate Admin |
| PATCH | /api/franchises/{id} | Corporate Admin |

## Revenue
| Method | Path | Roles |
|---|---|---|
| GET | /api/revenue | scoped, filters: franchiseId, from, to, category |
| POST | /api/revenue | Corporate Admin, Finance Analyst (ingestion) |
| GET | /api/revenue/summary | scoped, `groupBy=day\|week\|month\|quarter\|year\|category\|franchise` |

## Royalty Rules
| Method | Path | Roles |
|---|---|---|
| GET | /api/royalty-rules | Finance*, Admin |
| POST | /api/royalty-rules | Corporate Admin (creates new version, never mutates history) |
| GET | /api/royalty-rules/{id}/versions | Finance*, Admin |

## Settlement
| Method | Path | Roles |
|---|---|---|
| GET | /api/settlements | scoped |
| GET | /api/settlements/{id} | scoped |
| POST | /api/settlements/{id}/approve | Franchise Owner (franchise step) / Finance Approver, Finance Manager, Corporate Admin (finance step) |
| POST | /api/settlements/{id}/reject | same as above |
| POST | /api/settlements/{id}/dispute | Franchise Owner |
| POST | /api/settlements/{id}/hold | Finance Approver, Finance Manager, Corporate Admin |
| POST | /api/settlements/{id}/adjustment | Finance Analyst (proposes), Finance Approver (applies) |

## Payments
| Method | Path | Roles |
|---|---|---|
| GET | /api/payments | Finance*, Admin |
| POST | /api/payments/{settlementId}/initiate | Finance Approver, Finance Manager, Corporate Admin — requires `Idempotency-Key` header |
| GET | /api/payments/{id} | Finance*, Admin |

## Banking
| Method | Path | Roles |
|---|---|---|
| POST | /api/banking/plaid/link-token | Franchise Owner |
| POST | /api/banking/plaid/exchange-token | Franchise Owner |
| POST | /api/banking/plaid/webhook | signature-verified, no auth |
| GET | /api/banking/accounts | scoped |
| POST | /api/banking/accounts/{id}/activate | Finance Approver, Corporate Admin |
| POST | /api/banking/accounts/{id}/change-request | Franchise Owner |
| POST | /api/banking/accounts/{id}/approve-change | Finance Approver, Corporate Admin |

## Stripe / Webhooks
| Method | Path | Roles |
|---|---|---|
| POST | /api/webhooks/stripe | signature-verified, no auth |
| POST | /api/webhooks/plaid | signature-verified, no auth |

## Reports
| Method | Path | Roles |
|---|---|---|
| GET | /api/reports | scoped |
| POST | /api/reports/generate | Finance*, Admin |
| GET | /api/reports/{id}/download | scoped — returns short-lived S3 pre-signed URL |

## Approvals
| Method | Path | Roles |
|---|---|---|
| GET | /api/approvals | Finance*, Admin |
| POST | /api/approvals/{id}/decision | Finance Approver, Finance Manager, Corporate Admin |

## Reconciliation & Exceptions
| Method | Path | Roles |
|---|---|---|
| GET | /api/reconciliation | Finance*, Admin |
| GET | /api/exceptions | Finance*, Admin |
| POST | /api/exceptions/{id}/resolve | Finance Approver, Finance Manager, Corporate Admin |

## Audit
| Method | Path | Roles |
|---|---|---|
| GET | /api/audit | Finance*, Admin, Auditor |

## Admin
| Method | Path | Roles |
|---|---|---|
| GET/POST/PATCH | /api/admin/users | Corporate Admin |
| GET/POST/PATCH | /api/admin/approval-rules | Corporate Admin |
| GET/PATCH | /api/admin/config | Corporate Admin |
| GET | /api/admin/integrations/status | Corporate Admin |

### Conventions

- All list endpoints support `page`, `pageSize`, and relevant filters; responses are `{ data, page, pageSize, total }`.
- All mutating endpoints validate input server-side with `zod` schemas (`services/api/src/modules/*/schemas.ts`);
  invalid input returns `400` with field-level errors.
- All monetary fields are decimal strings, never floating point, to avoid rounding drift.
- Every response includes `X-Correlation-Id`, propagated from the request or generated, and logged end-to-end.
