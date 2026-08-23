import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool";
import { requireAuth } from "../auth/authMiddleware";
import { requireRole, franchiseScope, assertFranchiseAccess } from "../../lib/rbac";
import { asyncHandler } from "../../lib/asyncHandler";
import { recordAudit } from "../../lib/audit";
import { REVENUE_CATEGORIES } from "@chesstronics/shared";
import { ConflictError } from "../../lib/errors";

export const revenueRouter = Router();
revenueRouter.use(requireAuth);

const listQuerySchema = z.object({
  franchiseId: z.string().uuid().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  category: z.enum(REVENUE_CATEGORIES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

revenueRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = listQuerySchema.parse(req.query);
    if (q.franchiseId) assertFranchiseAccess(req.user!, q.franchiseId);
    const scope = franchiseScope(req.user!);

    const clauses: string[] = [];
    const params: unknown[] = [];
    if (q.franchiseId) {
      params.push(q.franchiseId);
      clauses.push(`franchise_id = $${params.length}`);
    } else if (scope !== null) {
      params.push(scope);
      clauses.push(`franchise_id = ANY($${params.length})`);
    }
    if (q.from) {
      params.push(q.from);
      clauses.push(`transaction_date >= $${params.length}`);
    }
    if (q.to) {
      params.push(q.to);
      clauses.push(`transaction_date <= $${params.length}`);
    }
    if (q.category) {
      params.push(q.category);
      clauses.push(`category_code = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";

    const countRes = await pool.query(`SELECT COUNT(*) FROM revenue_transaction ${where}`, params);
    params.push(q.pageSize, (q.page - 1) * q.pageSize);
    const { rows } = await pool.query(
      `SELECT * FROM revenue_transaction ${where} ORDER BY transaction_date DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({ data: rows, page: q.page, pageSize: q.pageSize, total: Number(countRes.rows[0].count) });
  })
);

const summaryQuerySchema = z.object({
  franchiseId: z.string().uuid().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  groupBy: z.enum(["day", "week", "month", "quarter", "year", "category", "franchise"]).default("month"),
});

const GROUP_BY_SQL: Record<string, string> = {
  day: "transaction_date",
  week: "date_trunc('week', transaction_date)",
  month: "date_trunc('month', transaction_date)",
  quarter: "date_trunc('quarter', transaction_date)",
  year: "date_trunc('year', transaction_date)",
  category: "category_code",
  franchise: "franchise_id",
};

revenueRouter.get(
  "/summary",
  asyncHandler(async (req, res) => {
    const q = summaryQuerySchema.parse(req.query);
    if (q.franchiseId) assertFranchiseAccess(req.user!, q.franchiseId);
    const scope = franchiseScope(req.user!);

    const clauses: string[] = [];
    const params: unknown[] = [];
    if (q.franchiseId) {
      params.push(q.franchiseId);
      clauses.push(`franchise_id = $${params.length}`);
    } else if (scope !== null) {
      params.push(scope);
      clauses.push(`franchise_id = ANY($${params.length})`);
    }
    if (q.from) {
      params.push(q.from);
      clauses.push(`transaction_date >= $${params.length}`);
    }
    if (q.to) {
      params.push(q.to);
      clauses.push(`transaction_date <= $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const groupCol = GROUP_BY_SQL[q.groupBy];

    const { rows } = await pool.query(
      `SELECT ${groupCol} AS bucket, SUM(gross_amount) AS gross, SUM(refund_amount) AS refunds,
              SUM(discount_amount) AS discounts, SUM(net_amount) AS net, COUNT(*) AS transaction_count
       FROM revenue_transaction ${where} GROUP BY bucket ORDER BY bucket`,
      params
    );
    res.json({ data: rows, groupBy: q.groupBy });
  })
);

const createRevenueSchema = z.object({
  franchiseId: z.string().uuid(),
  locationId: z.string().uuid(),
  transactionDate: z.string(),
  category: z.enum(REVENUE_CATEGORIES),
  grossAmount: z.number().nonnegative(),
  discountAmount: z.number().nonnegative().default(0),
  refundAmount: z.number().nonnegative().default(0),
  taxAmount: z.number().nonnegative().default(0),
  processingFee: z.number().nonnegative().default(0),
  studentId: z.string().uuid().optional(),
  playerId: z.string().uuid().optional(),
  transactionRef: z.string().min(1),
  paymentSource: z.string().optional(),
});

revenueRouter.post(
  "/",
  requireRole("CORPORATE_ADMIN", "FINANCE_ANALYST"),
  asyncHandler(async (req, res) => {
    const input = createRevenueSchema.parse(req.body);
    assertFranchiseAccess(req.user!, input.franchiseId);

    // Duplicate-transaction protection: same franchise + external reference must be unique.
    const dup = await pool.query(
      `SELECT id FROM revenue_transaction WHERE franchise_id = $1 AND transaction_ref = $2`,
      [input.franchiseId, input.transactionRef]
    );
    if (dup.rows.length > 0) throw new ConflictError("A transaction with this reference already exists");

    const netAmount =
      input.grossAmount - input.discountAmount - input.refundAmount - input.taxAmount - input.processingFee;

    const { rows } = await pool.query(
      `INSERT INTO revenue_transaction
        (franchise_id, location_id, transaction_date, category_code, gross_amount, discount_amount,
         refund_amount, tax_amount, processing_fee, net_amount, student_id, player_id, transaction_ref, payment_source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [
        input.franchiseId,
        input.locationId,
        input.transactionDate,
        input.category,
        input.grossAmount,
        input.discountAmount,
        input.refundAmount,
        input.taxAmount,
        input.processingFee,
        netAmount,
        input.studentId ?? null,
        input.playerId ?? null,
        input.transactionRef,
        input.paymentSource ?? null,
      ]
    );

    await recordAudit({
      actor: req.user!,
      action: "REVENUE_TRANSACTION_CREATED",
      objectType: "revenue_transaction",
      objectId: rows[0].id,
      newValue: rows[0],
      correlationId: req.correlationId,
      ip: req.ip,
    });

    res.status(201).json({ data: rows[0] });
  })
);
