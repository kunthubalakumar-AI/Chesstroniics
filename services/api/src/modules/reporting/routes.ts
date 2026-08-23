import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool";
import { requireAuth } from "../auth/authMiddleware";
import { requireRole, franchiseScope, assertFranchiseAccess } from "../../lib/rbac";
import { asyncHandler } from "../../lib/asyncHandler";
import { NotFoundError } from "../../lib/errors";
import { generateReport } from "./reportService";
import { readReportFile } from "./reportStorage";

export const reportingRouter = Router();
reportingRouter.use(requireAuth);

reportingRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const scope = franchiseScope(req.user!);
    const { rows } = await pool.query(
      scope === null
        ? `SELECT * FROM report ORDER BY generated_at DESC LIMIT 200`
        : `SELECT * FROM report WHERE franchise_id = ANY($1) OR franchise_id IS NULL ORDER BY generated_at DESC LIMIT 200`,
      scope === null ? [] : [scope]
    );
    res.json({ data: rows });
  })
);

const generateSchema = z.object({
  type: z.enum(["DAILY_FINANCIAL", "STUDENT_ANALYTICS", "TOURNAMENT_ANALYTICS", "REVENUE_ANALYTICS"]),
  format: z.enum(["CSV", "JSON", "PDF", "XLSX"]).default("CSV"),
  franchiseId: z.string().uuid().optional(),
  periodStart: z.string(),
  periodEnd: z.string(),
});

reportingRouter.post(
  "/generate",
  requireRole("FINANCE_ANALYST", "FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN"),
  asyncHandler(async (req, res) => {
    const input = generateSchema.parse(req.body);
    if (input.franchiseId) assertFranchiseAccess(req.user!, input.franchiseId);
    const result = await generateReport(input.type, input.format, input.franchiseId ?? null, input.periodStart, input.periodEnd);
    res.status(201).json({ data: result });
  })
);

reportingRouter.get(
  "/:id/download",
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(`SELECT * FROM report WHERE id = $1`, [req.params.id]);
    if (rows.length === 0) throw new NotFoundError();
    if (rows[0].franchise_id) assertFranchiseAccess(req.user!, rows[0].franchise_id);

    // Production: return a short-lived S3 pre-signed GET URL instead of streaming through the API.
    const content = readReportFile(rows[0].s3_key);
    res.setHeader("Content-Disposition", `attachment; filename="${rows[0].report_type}.${rows[0].format.toLowerCase()}"`);
    res.send(content);
  })
);
