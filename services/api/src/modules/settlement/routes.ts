import { Router } from "express";
import { z } from "zod";
import { pool, withTransaction } from "../../db/pool";
import { requireAuth } from "../auth/authMiddleware";
import { requireRole, franchiseScope, assertFranchiseAccess } from "../../lib/rbac";
import { asyncHandler } from "../../lib/asyncHandler";
import { recordAudit } from "../../lib/audit";
import { NotFoundError, ValidationError } from "../../lib/errors";
import { generateSettlement, transitionSettlement } from "./settlementService";
import { createApprovalChain } from "../approval/approvalService";

export const settlementRouter = Router();
settlementRouter.use(requireAuth);

const listQuerySchema = z.object({
  franchiseId: z.string().uuid().optional(),
  status: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
});

settlementRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = listQuerySchema.parse(req.query);
    if (q.franchiseId) assertFranchiseAccess(req.user!, q.franchiseId);
    const scope = franchiseScope(req.user!);

    const clauses: string[] = [];
    const params: unknown[] = [];
    if (q.franchiseId) {
      params.push(q.franchiseId);
      clauses.push(`s.franchise_id = $${params.length}`);
    } else if (scope !== null) {
      params.push(scope);
      clauses.push(`s.franchise_id = ANY($${params.length})`);
    }
    if (q.status) {
      params.push(q.status);
      clauses.push(`s.status = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";

    const countRes = await pool.query(`SELECT COUNT(*) FROM settlement s ${where}`, params);
    params.push(q.pageSize, (q.page - 1) * q.pageSize);
    const { rows } = await pool.query(
      `SELECT s.*, f.name AS franchise_name FROM settlement s JOIN franchise f ON f.id = s.franchise_id
       ${where} ORDER BY s.period_start DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    res.json({ data: rows, page: q.page, pageSize: q.pageSize, total: Number(countRes.rows[0].count) });
  })
);

settlementRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT s.*, f.name AS franchise_name, ba.institution_name, ba.account_mask
       FROM settlement s JOIN franchise f ON f.id = s.franchise_id
       LEFT JOIN bank_account ba ON ba.id = s.bank_account_id
       WHERE s.id = $1`,
      [req.params.id]
    );
    if (rows.length === 0) throw new NotFoundError();
    assertFranchiseAccess(req.user!, rows[0].franchise_id);

    const [lineItems, adjustments, approvals, audit] = await Promise.all([
      pool.query(`SELECT * FROM settlement_line_item WHERE settlement_id = $1`, [req.params.id]),
      pool.query(`SELECT * FROM settlement_adjustment WHERE settlement_id = $1 ORDER BY created_at`, [req.params.id]),
      pool.query(`SELECT * FROM approval WHERE settlement_id = $1 ORDER BY created_at`, [req.params.id]),
      pool.query(
        `SELECT * FROM audit_event WHERE object_type = 'settlement' AND object_id = $1 ORDER BY "timestamp"`,
        [req.params.id]
      ),
    ]);

    res.json({
      data: rows[0],
      lineItems: lineItems.rows,
      adjustments: adjustments.rows,
      approvals: approvals.rows,
      timeline: audit.rows,
    });
  })
);

const generateSchema = z.object({
  franchiseId: z.string().uuid(),
  locationId: z.string().uuid(),
  periodStart: z.string(),
  periodEnd: z.string(),
});

settlementRouter.post(
  "/generate",
  requireRole("CORPORATE_ADMIN", "FINANCE_ANALYST"),
  asyncHandler(async (req, res) => {
    const input = generateSchema.parse(req.body);
    const id = await generateSettlement(input.franchiseId, input.locationId, input.periodStart, input.periodEnd, req.user!);
    res.status(201).json({ data: { id } });
  })
);

settlementRouter.post(
  "/:id/approve",
  requireRole("FRANCHISE_OWNER"),
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(`SELECT * FROM settlement WHERE id = $1`, [req.params.id]);
    if (rows.length === 0) throw new NotFoundError();
    assertFranchiseAccess(req.user!, rows[0].franchise_id);

    const updated = await transitionSettlement({
      settlementId: req.params.id,
      toStatus: "FRANCHISE_APPROVED",
      actor: req.user!,
      correlationId: req.correlationId,
      ip: req.ip,
    });

    await withTransaction((client) => createApprovalChain(req.params.id, Number(rows[0].net_settlement), client));

    res.json({ data: updated });
  })
);

settlementRouter.post(
  "/:id/reject",
  requireRole("FRANCHISE_OWNER", "FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN"),
  asyncHandler(async (req, res) => {
    const updated = await transitionSettlement({
      settlementId: req.params.id,
      toStatus: "REJECTED",
      actor: req.user!,
      correlationId: req.correlationId,
      ip: req.ip,
    });
    res.json({ data: updated });
  })
);

const disputeSchema = z.object({
  reasonCategory: z.string().min(1),
  comments: z.string().optional(),
  amountDisputed: z.number().nonnegative().optional(),
});

settlementRouter.post(
  "/:id/dispute",
  requireRole("FRANCHISE_OWNER"),
  asyncHandler(async (req, res) => {
    const input = disputeSchema.parse(req.body);
    const { rows } = await pool.query(`SELECT * FROM settlement WHERE id = $1`, [req.params.id]);
    if (rows.length === 0) throw new NotFoundError();
    assertFranchiseAccess(req.user!, rows[0].franchise_id);

    await pool.query(
      `INSERT INTO dispute (settlement_id, raised_by, reason_category, comments, amount_disputed)
       VALUES ($1,$2,$3,$4,$5)`,
      [req.params.id, req.user!.id, input.reasonCategory, input.comments ?? null, input.amountDisputed ?? null]
    );

    const updated = await transitionSettlement({
      settlementId: req.params.id,
      toStatus: "MANUAL_REVIEW",
      actor: req.user!,
      comments: `Dispute: ${input.reasonCategory}`,
      correlationId: req.correlationId,
      ip: req.ip,
    });
    res.json({ data: updated });
  })
);

settlementRouter.post(
  "/:id/hold",
  requireRole("FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN"),
  asyncHandler(async (req, res) => {
    const updated = await transitionSettlement({
      settlementId: req.params.id,
      toStatus: "ON_HOLD",
      actor: req.user!,
      correlationId: req.correlationId,
      ip: req.ip,
    });
    res.json({ data: updated });
  })
);

const adjustmentSchema = z.object({
  type: z.enum(["CREDIT", "MANUAL_ADJUSTMENT", "PROCESSING_FEE", "DISPUTE_ADJUSTMENT"]),
  amount: z.number(),
  reason: z.string().min(1),
});

settlementRouter.post(
  "/:id/adjustment",
  requireRole("FINANCE_ANALYST", "FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN"),
  asyncHandler(async (req, res) => {
    const input = adjustmentSchema.parse(req.body);
    const { rows } = await pool.query(`SELECT * FROM settlement WHERE id = $1`, [req.params.id]);
    if (rows.length === 0) throw new NotFoundError();

    const isApprover = req.user!.roles.some((r) => ["FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN"].includes(r));
    const status = isApprover ? "APPROVED" : "PENDING";

    const { rows: adj } = await pool.query(
      `INSERT INTO settlement_adjustment (settlement_id, type, amount, reason, requested_by, approved_by, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.params.id, input.type, input.amount, input.reason, req.user!.id, isApprover ? req.user!.id : null, status]
    );

    if (status === "APPROVED") {
      await pool.query(
        `UPDATE settlement SET adjustment_amount = adjustment_amount + $1, net_settlement = net_settlement + $1 WHERE id = $2`,
        [input.amount, req.params.id]
      );
    }

    await recordAudit({
      actor: req.user!,
      action: "SETTLEMENT_ADJUSTMENT_" + status,
      objectType: "settlement_adjustment",
      objectId: adj[0].id,
      newValue: adj[0],
      correlationId: req.correlationId,
      ip: req.ip,
    });

    res.status(201).json({ data: adj[0] });
  })
);
