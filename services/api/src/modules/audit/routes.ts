import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool";
import { requireAuth } from "../auth/authMiddleware";
import { requireRole } from "../../lib/rbac";
import { asyncHandler } from "../../lib/asyncHandler";

export const auditRouter = Router();
auditRouter.use(requireAuth);

const querySchema = z.object({
  objectType: z.string().optional(),
  objectId: z.string().optional(),
  action: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

/** Read-only view over the append-only audit_event table. No route in this module ever writes to it. */
auditRouter.get(
  "/",
  requireRole("FINANCE_ANALYST", "FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN", "AUDITOR"),
  asyncHandler(async (req, res) => {
    const q = querySchema.parse(req.query);
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (q.objectType) {
      params.push(q.objectType);
      clauses.push(`object_type = $${params.length}`);
    }
    if (q.objectId) {
      params.push(q.objectId);
      clauses.push(`object_id = $${params.length}`);
    }
    if (q.action) {
      params.push(q.action);
      clauses.push(`action = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const countRes = await pool.query(`SELECT COUNT(*) FROM audit_event ${where}`, params);
    params.push(q.pageSize, (q.page - 1) * q.pageSize);
    const { rows } = await pool.query(
      `SELECT * FROM audit_event ${where} ORDER BY "timestamp" DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    res.json({ data: rows, page: q.page, pageSize: q.pageSize, total: Number(countRes.rows[0].count) });
  })
);
