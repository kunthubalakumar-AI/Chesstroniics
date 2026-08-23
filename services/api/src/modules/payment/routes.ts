import { Router } from "express";
import { pool } from "../../db/pool";
import { requireAuth } from "../auth/authMiddleware";
import { requireRole, franchiseScope, assertFranchiseAccess } from "../../lib/rbac";
import { asyncHandler } from "../../lib/asyncHandler";
import { requireIdempotencyKey } from "../../lib/idempotency";
import { NotFoundError } from "../../lib/errors";
import { initiatePayment } from "./paymentService";

export const paymentRouter = Router();
paymentRouter.use(requireAuth);

paymentRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const scope = franchiseScope(req.user!);
    const { rows } = await pool.query(
      scope === null
        ? `SELECT p.*, f.name AS franchise_name, ba.institution_name, ba.account_mask
           FROM payment p JOIN franchise f ON f.id = p.franchise_id JOIN bank_account ba ON ba.id = p.destination_bank_account_id
           ORDER BY p.created_at DESC`
        : `SELECT p.*, f.name AS franchise_name, ba.institution_name, ba.account_mask
           FROM payment p JOIN franchise f ON f.id = p.franchise_id JOIN bank_account ba ON ba.id = p.destination_bank_account_id
           WHERE p.franchise_id = ANY($1) ORDER BY p.created_at DESC`,
      scope === null ? [] : [scope]
    );
    res.json({ data: rows });
  })
);

paymentRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(`SELECT * FROM payment WHERE id = $1`, [req.params.id]);
    if (rows.length === 0) throw new NotFoundError();
    assertFranchiseAccess(req.user!, rows[0].franchise_id);
    const events = await pool.query(`SELECT * FROM payment_event WHERE payment_id = $1 ORDER BY occurred_at`, [
      req.params.id,
    ]);
    res.json({ data: rows[0], events: events.rows });
  })
);

paymentRouter.post(
  "/:settlementId/initiate",
  requireRole("FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN"),
  asyncHandler(async (req, res) => {
    const idempotencyKey = requireIdempotencyKey(req);
    const { payment, replay } = await initiatePayment(req.params.settlementId, idempotencyKey, req.user!);
    res.status(replay ? 200 : 201).json({ data: payment, replay });
  })
);
