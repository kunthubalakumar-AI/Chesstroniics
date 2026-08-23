import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool";
import { requireAuth } from "../auth/authMiddleware";
import { requireRole, franchiseScope, assertFranchiseAccess } from "../../lib/rbac";
import { asyncHandler } from "../../lib/asyncHandler";
import { recordAudit } from "../../lib/audit";
import { NotFoundError } from "../../lib/errors";

export const franchiseRouter = Router();
franchiseRouter.use(requireAuth);

franchiseRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const scope = franchiseScope(req.user!);
    const { rows } = await pool.query(
      scope === null
        ? `SELECT * FROM franchise ORDER BY name`
        : `SELECT * FROM franchise WHERE id = ANY($1) ORDER BY name`,
      scope === null ? [] : [scope]
    );
    res.json({ data: rows });
  })
);

franchiseRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    assertFranchiseAccess(req.user!, req.params.id);
    const { rows } = await pool.query(`SELECT * FROM franchise WHERE id = $1`, [req.params.id]);
    if (rows.length === 0) throw new NotFoundError();
    res.json({ data: rows[0] });
  })
);

franchiseRouter.get(
  "/:id/locations",
  asyncHandler(async (req, res) => {
    assertFranchiseAccess(req.user!, req.params.id);
    const { rows } = await pool.query(`SELECT * FROM franchise_location WHERE franchise_id = $1 ORDER BY name`, [
      req.params.id,
    ]);
    res.json({ data: rows });
  })
);

franchiseRouter.get(
  "/:id/dashboard",
  asyncHandler(async (req, res) => {
    assertFranchiseAccess(req.user!, req.params.id);
    const franchiseId = req.params.id;

    const [revenueMtd, pendingSettlement, ytd, nextSettlement, bank] = await Promise.all([
      pool.query(
        `SELECT COALESCE(SUM(net_amount),0) AS total FROM revenue_transaction
         WHERE franchise_id = $1 AND transaction_date >= date_trunc('month', now())`,
        [franchiseId]
      ),
      pool.query(
        `SELECT COALESCE(SUM(net_settlement),0) AS total FROM settlement
         WHERE franchise_id = $1 AND status NOT IN ('PAID','CANCELLED','REJECTED')`,
        [franchiseId]
      ),
      pool.query(
        `SELECT COALESCE(SUM(net_amount),0) AS revenue, COALESCE(SUM(royalty_amount),0) AS royalty
         FROM revenue_transaction rt LEFT JOIN settlement s ON s.id = rt.settlement_id
         WHERE rt.franchise_id = $1 AND rt.transaction_date >= date_trunc('year', now())`,
        [franchiseId]
      ),
      pool.query(
        `SELECT * FROM settlement WHERE franchise_id = $1 AND status NOT IN ('PAID','CANCELLED','REJECTED')
         ORDER BY period_start DESC LIMIT 1`,
        [franchiseId]
      ),
      pool.query(`SELECT * FROM bank_account WHERE franchise_id = $1 ORDER BY connected_at DESC LIMIT 1`, [
        franchiseId,
      ]),
    ]);

    res.json({
      currentMonthRevenue: revenueMtd.rows[0].total,
      pendingSettlement: pendingSettlement.rows[0].total,
      ytdRevenue: ytd.rows[0].revenue,
      ytdRoyalty: ytd.rows[0].royalty,
      latestSettlement: nextSettlement.rows[0] ?? null,
      bankAccount: bank.rows[0] ?? null,
    });
  })
);

const createFranchiseSchema = z.object({
  name: z.string().min(1),
  territory: z.string().optional(),
});

franchiseRouter.post(
  "/",
  requireRole("CORPORATE_ADMIN"),
  asyncHandler(async (req, res) => {
    const input = createFranchiseSchema.parse(req.body);
    const { rows } = await pool.query(
      `INSERT INTO franchise (name, territory) VALUES ($1, $2) RETURNING *`,
      [input.name, input.territory ?? null]
    );
    await recordAudit({
      actor: req.user!,
      action: "FRANCHISE_CREATED",
      objectType: "franchise",
      objectId: rows[0].id,
      newValue: rows[0],
      correlationId: req.correlationId,
      ip: req.ip,
    });
    res.status(201).json({ data: rows[0] });
  })
);

const updateFranchiseSchema = z.object({
  name: z.string().min(1).optional(),
  territory: z.string().optional(),
  status: z.enum(["ACTIVE", "ONBOARDING", "SUSPENDED", "CLOSED"]).optional(),
});

franchiseRouter.patch(
  "/:id",
  requireRole("CORPORATE_ADMIN"),
  asyncHandler(async (req, res) => {
    const input = updateFranchiseSchema.parse(req.body);
    const { rows: before } = await pool.query(`SELECT * FROM franchise WHERE id = $1`, [req.params.id]);
    if (before.length === 0) throw new NotFoundError();

    const { rows } = await pool.query(
      `UPDATE franchise SET name = COALESCE($1,name), territory = COALESCE($2,territory),
       status = COALESCE($3,status), updated_at = now() WHERE id = $4 RETURNING *`,
      [input.name ?? null, input.territory ?? null, input.status ?? null, req.params.id]
    );
    await recordAudit({
      actor: req.user!,
      action: "FRANCHISE_UPDATED",
      objectType: "franchise",
      objectId: req.params.id,
      oldValue: before[0],
      newValue: rows[0],
      correlationId: req.correlationId,
      ip: req.ip,
    });
    res.json({ data: rows[0] });
  })
);
