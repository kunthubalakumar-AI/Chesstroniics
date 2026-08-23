import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool";
import { requireAuth } from "../auth/authMiddleware";
import { requireRole, franchiseScope } from "../../lib/rbac";
import { asyncHandler } from "../../lib/asyncHandler";
import { recordAudit } from "../../lib/audit";
import { NotFoundError } from "../../lib/errors";

export const exceptionsRouter = Router();
exceptionsRouter.use(requireAuth);

exceptionsRouter.get(
  "/",
  requireRole("FINANCE_ANALYST", "FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN"),
  asyncHandler(async (req, res) => {
    const scope = franchiseScope(req.user!);
    const { rows } = await pool.query(
      `SELECT e.*, f.name AS franchise_name, u.full_name AS owner_name,
              EXTRACT(day FROM now() - e.created_at) AS age_days
       FROM exception_case e
       LEFT JOIN franchise f ON f.id = e.franchise_id
       LEFT JOIN app_user u ON u.id = e.owner_user_id
       WHERE e.status != 'RESOLVED' ${scope === null ? "" : "AND (e.franchise_id = ANY($1) OR e.franchise_id IS NULL)"}
       ORDER BY CASE e.priority WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END, e.created_at`,
      scope === null ? [] : [scope]
    );
    res.json({ data: rows });
  })
);

const resolveSchema = z.object({ resolutionNotes: z.string().min(1) });

exceptionsRouter.post(
  "/:id/resolve",
  requireRole("FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN"),
  asyncHandler(async (req, res) => {
    const input = resolveSchema.parse(req.body);
    const { rows } = await pool.query(
      `UPDATE exception_case SET status = 'RESOLVED', resolution_notes = $1, resolved_at = now(), owner_user_id = $2
       WHERE id = $3 RETURNING *`,
      [input.resolutionNotes, req.user!.id, req.params.id]
    );
    if (rows.length === 0) throw new NotFoundError();

    await recordAudit({
      actor: req.user!,
      action: "EXCEPTION_RESOLVED",
      objectType: "exception_case",
      objectId: req.params.id,
      newValue: rows[0],
      correlationId: req.correlationId,
      ip: req.ip,
    });

    res.json({ data: rows[0] });
  })
);
