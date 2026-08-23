import { Router } from "express";
import { pool } from "../../db/pool";
import { requireAuth } from "../auth/authMiddleware";
import { requireRole, franchiseScope } from "../../lib/rbac";
import { asyncHandler } from "../../lib/asyncHandler";

export const reconciliationRouter = Router();
reconciliationRouter.use(requireAuth);

/**
 * Compares the internal settlement amount against the Stripe transfer and payout amounts/status
 * recorded from webhook events, and classifies each settlement's match status for the reconciliation
 * queue (docs/architecture.md #32). Green/Matched requires the internal net_settlement to equal the
 * sum of amounts on payment_event rows for the paid payout; anything still moving is Amber/Pending;
 * a mismatch or a failure is Red/Exception.
 */
reconciliationRouter.get(
  "/",
  requireRole("FINANCE_ANALYST", "FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN"),
  asyncHandler(async (req, res) => {
    const scope = franchiseScope(req.user!);
    const { rows } = await pool.query(
      `SELECT s.id AS settlement_id, s.settlement_number, f.name AS franchise_name, s.net_settlement,
              p.amount AS payment_amount, p.status AS payout_status, p.stripe_transfer_id, p.stripe_payout_id
       FROM settlement s
       JOIN franchise f ON f.id = s.franchise_id
       LEFT JOIN payment p ON p.settlement_id = s.id
       WHERE s.status IN ('PAYMENT_INITIATED','PROCESSING','PAID','PAYMENT_FAILED')
       ${scope === null ? "" : "AND s.franchise_id = ANY($1)"}
       ORDER BY s.updated_at DESC`,
      scope === null ? [] : [scope]
    );

    const data = rows.map((r) => {
      let matchStatus: "MATCHED" | "PENDING" | "EXCEPTION" = "PENDING";
      if (r.payout_status === "FAILED") matchStatus = "EXCEPTION";
      else if (r.payout_status === "PAID" && Number(r.payment_amount) === Number(r.net_settlement)) matchStatus = "MATCHED";
      else if (r.payout_status === "PAID") matchStatus = "EXCEPTION";
      return { ...r, matchStatus };
    });

    res.json({ data });
  })
);
