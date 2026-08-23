import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool";
import { requireAuth } from "../auth/authMiddleware";
import { requireRole } from "../../lib/rbac";
import { asyncHandler } from "../../lib/asyncHandler";
import { recordAudit } from "../../lib/audit";
import { REVENUE_CATEGORIES } from "@chesstronics/shared";

export const royaltyRouter = Router();
royaltyRouter.use(requireAuth);

royaltyRouter.get(
  "/",
  requireRole("CORPORATE_ADMIN", "FINANCE_ANALYST", "FINANCE_APPROVER", "FINANCE_MANAGER", "AUDITOR"),
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT r.*, v.version AS current_version, v.royalty_percentage, v.effective_date, v.expiration_date
       FROM royalty_rule r
       LEFT JOIN LATERAL (
         SELECT * FROM royalty_rule_version v WHERE v.royalty_rule_id = r.id
         AND v.effective_date <= now() AND (v.expiration_date IS NULL OR v.expiration_date >= now())
         ORDER BY v.version DESC LIMIT 1
       ) v ON true
       ORDER BY r.name`
    );
    res.json({ data: rows });
  })
);

royaltyRouter.get(
  "/:id/versions",
  requireRole("CORPORATE_ADMIN", "FINANCE_ANALYST", "FINANCE_APPROVER", "FINANCE_MANAGER", "AUDITOR"),
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT * FROM royalty_rule_version WHERE royalty_rule_id = $1 ORDER BY version DESC`,
      [req.params.id]
    );
    res.json({ data: rows });
  })
);

const createRuleSchema = z.object({
  name: z.string().min(1),
  franchiseId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
});

royaltyRouter.post(
  "/",
  requireRole("CORPORATE_ADMIN"),
  asyncHandler(async (req, res) => {
    const input = createRuleSchema.parse(req.body);
    const { rows } = await pool.query(
      `INSERT INTO royalty_rule (name, franchise_id, location_id) VALUES ($1,$2,$3) RETURNING *`,
      [input.name, input.franchiseId ?? null, input.locationId ?? null]
    );
    await recordAudit({
      actor: req.user!,
      action: "ROYALTY_RULE_CREATED",
      objectType: "royalty_rule",
      objectId: rows[0].id,
      newValue: rows[0],
      correlationId: req.correlationId,
      ip: req.ip,
    });
    res.status(201).json({ data: rows[0] });
  })
);

const createVersionSchema = z.object({
  royaltyPercentage: z.number().min(0).max(1),
  minRoyalty: z.number().min(0).default(0),
  fixedRoyalty: z.number().min(0).nullable().optional(),
  categoryOverrides: z.record(z.enum(REVENUE_CATEGORIES), z.number().min(0).max(1)).default({}),
  processingFeePct: z.number().min(0).max(1).default(0),
  marketingFeePct: z.number().min(0).max(1).default(0),
  promoWaiver: z.boolean().default(false),
  effectiveDate: z.string(),
  expirationDate: z.string().nullable().optional(),
});

/**
 * Royalty rules are NEVER mutated in place — every change creates a new immutable version, so
 * settlements computed under an earlier version stay reproducible (Critical Financial Control #8).
 */
royaltyRouter.post(
  "/:id/versions",
  requireRole("CORPORATE_ADMIN"),
  asyncHandler(async (req, res) => {
    const input = createVersionSchema.parse(req.body);
    const { rows: latest } = await pool.query(
      `SELECT COALESCE(MAX(version), 0) AS max_version FROM royalty_rule_version WHERE royalty_rule_id = $1`,
      [req.params.id]
    );
    const nextVersion = Number(latest[0].max_version) + 1;

    const { rows } = await pool.query(
      `INSERT INTO royalty_rule_version
        (royalty_rule_id, version, royalty_percentage, min_royalty, fixed_royalty, category_overrides,
         processing_fee_pct, marketing_fee_pct, promo_waiver, effective_date, expiration_date, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [
        req.params.id,
        nextVersion,
        input.royaltyPercentage,
        input.minRoyalty,
        input.fixedRoyalty ?? null,
        JSON.stringify(input.categoryOverrides),
        input.processingFeePct,
        input.marketingFeePct,
        input.promoWaiver,
        input.effectiveDate,
        input.expirationDate ?? null,
        req.user!.id,
      ]
    );

    await recordAudit({
      actor: req.user!,
      action: "ROYALTY_RULE_VERSION_CREATED",
      objectType: "royalty_rule_version",
      objectId: rows[0].id,
      newValue: rows[0],
      correlationId: req.correlationId,
      ip: req.ip,
    });

    res.status(201).json({ data: rows[0] });
  })
);
