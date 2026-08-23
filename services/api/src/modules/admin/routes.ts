import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool";
import { requireAuth } from "../auth/authMiddleware";
import { requireRole } from "../../lib/rbac";
import { asyncHandler } from "../../lib/asyncHandler";
import { recordAudit } from "../../lib/audit";
import { NotFoundError } from "../../lib/errors";
import { hashPassword } from "../auth/passwords";
import { ROLES } from "@chesstronics/shared";
import { config } from "../../config";

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole("CORPORATE_ADMIN"));

// ---- Users ----

adminRouter.get(
  "/users",
  asyncHandler(async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT u.id, u.email, u.full_name, u.status, u.mfa_enabled, u.last_login_at,
              COALESCE(json_agg(json_build_object('role', ur.role_code, 'franchiseId', ur.franchise_id))
                       FILTER (WHERE ur.role_code IS NOT NULL), '[]') AS roles
       FROM app_user u LEFT JOIN user_role ur ON ur.user_id = u.id
       GROUP BY u.id ORDER BY u.full_name`
    );
    res.json({ data: rows });
  })
);

const createUserSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(1),
  roles: z.array(z.enum(ROLES)).min(1),
  franchiseId: z.string().uuid().optional(),
  temporaryPassword: z.string().min(8),
});

adminRouter.post(
  "/users",
  asyncHandler(async (req, res) => {
    const input = createUserSchema.parse(req.body);
    const { rows } = await pool.query(
      `INSERT INTO app_user (email, full_name, status) VALUES ($1,$2,'ACTIVE') RETURNING *`,
      [input.email, input.fullName]
    );
    const passwordHash = await hashPassword(input.temporaryPassword);
    await pool.query(`INSERT INTO auth_credential (user_id, password_hash) VALUES ($1,$2)`, [rows[0].id, passwordHash]);
    for (const role of input.roles) {
      await pool.query(`INSERT INTO user_role (user_id, role_code, franchise_id) VALUES ($1,$2,$3)`, [
        rows[0].id,
        role,
        input.franchiseId ?? null,
      ]);
    }
    await recordAudit({
      actor: req.user!,
      action: "USER_CREATED",
      objectType: "app_user",
      objectId: rows[0].id,
      newValue: { email: input.email, roles: input.roles },
      correlationId: req.correlationId,
      ip: req.ip,
    });
    res.status(201).json({ data: rows[0] });
  })
);

const updateUserSchema = z.object({
  status: z.enum(["ACTIVE", "DISABLED", "LOCKED"]).optional(),
  resetMfa: z.boolean().optional(),
  addRole: z.object({ role: z.enum(ROLES), franchiseId: z.string().uuid().optional() }).optional(),
  removeRole: z.object({ role: z.enum(ROLES), franchiseId: z.string().uuid().optional() }).optional(),
});

adminRouter.patch(
  "/users/:id",
  asyncHandler(async (req, res) => {
    const input = updateUserSchema.parse(req.body);
    const { rows: before } = await pool.query(`SELECT * FROM app_user WHERE id = $1`, [req.params.id]);
    if (before.length === 0) throw new NotFoundError();

    if (input.status) {
      await pool.query(`UPDATE app_user SET status = $1, updated_at = now() WHERE id = $2`, [input.status, req.params.id]);
    }
    if (input.resetMfa) {
      await pool.query(`UPDATE app_user SET mfa_enabled = false WHERE id = $1`, [req.params.id]);
    }
    if (input.addRole) {
      await pool.query(
        `INSERT INTO user_role (user_id, role_code, franchise_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
        [req.params.id, input.addRole.role, input.addRole.franchiseId ?? null]
      );
    }
    if (input.removeRole) {
      await pool.query(`DELETE FROM user_role WHERE user_id = $1 AND role_code = $2 AND franchise_id IS NOT DISTINCT FROM $3`, [
        req.params.id,
        input.removeRole.role,
        input.removeRole.franchiseId ?? null,
      ]);
    }

    await recordAudit({
      actor: req.user!,
      action: "USER_UPDATED",
      objectType: "app_user",
      objectId: req.params.id,
      oldValue: before[0],
      newValue: input,
      correlationId: req.correlationId,
      ip: req.ip,
    });

    const { rows: after } = await pool.query(`SELECT * FROM app_user WHERE id = $1`, [req.params.id]);
    res.json({ data: after[0] });
  })
);

// ---- Approval Rules ----

adminRouter.get(
  "/approval-rules",
  asyncHandler(async (_req, res) => {
    const { rows } = await pool.query(`SELECT * FROM approval_rule ORDER BY min_amount`);
    res.json({ data: rows });
  })
);

const approvalRuleSchema = z.object({
  workflowId: z.string().uuid(),
  minAmount: z.number().nonnegative(),
  maxAmount: z.number().positive().nullable(),
  requiredRoles: z.array(z.enum(ROLES)).min(1),
  description: z.string().optional(),
});

adminRouter.post(
  "/approval-rules",
  asyncHandler(async (req, res) => {
    const input = approvalRuleSchema.parse(req.body);
    const { rows } = await pool.query(
      `INSERT INTO approval_rule (workflow_id, min_amount, max_amount, required_roles, description)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [input.workflowId, input.minAmount, input.maxAmount, input.requiredRoles, input.description ?? null]
    );
    await recordAudit({
      actor: req.user!,
      action: "APPROVAL_RULE_CREATED",
      objectType: "approval_rule",
      objectId: rows[0].id,
      newValue: rows[0],
      correlationId: req.correlationId,
      ip: req.ip,
    });
    res.status(201).json({ data: rows[0] });
  })
);

// ---- System Configuration ----

adminRouter.get(
  "/config",
  asyncHandler(async (_req, res) => {
    const { rows } = await pool.query(`SELECT * FROM system_config ORDER BY key`);
    res.json({ data: rows });
  })
);

const configUpdateSchema = z.object({ value: z.unknown() });

adminRouter.patch(
  "/config/:key",
  asyncHandler(async (req, res) => {
    const input = configUpdateSchema.parse(req.body);
    const { rows } = await pool.query(
      `UPDATE system_config SET value = $1, updated_by = $2, updated_at = now() WHERE key = $3 RETURNING *`,
      [JSON.stringify(input.value), req.user!.id, req.params.key]
    );
    if (rows.length === 0) throw new NotFoundError();
    await recordAudit({
      actor: req.user!,
      action: "CONFIG_UPDATED",
      objectType: "system_config",
      objectId: req.params.key,
      newValue: rows[0],
      correlationId: req.correlationId,
      ip: req.ip,
    });
    res.json({ data: rows[0] });
  })
);

// ---- Integration status ----

adminRouter.get(
  "/integrations/status",
  asyncHandler(async (_req, res) => {
    const { rows: recentWebhooks } = await pool.query(
      `SELECT provider, processing_status, COUNT(*) FROM webhook_event
       WHERE received_at > now() - interval '24 hours' GROUP BY provider, processing_status`
    );
    res.json({
      data: {
        plaid: { mode: config.plaid.useMock ? "mock" : "live", status: "connected" },
        stripe: { mode: config.stripe.useMock ? "mock" : "live", status: "connected" },
        ses: { mode: config.ses.useMock ? "mock" : "live", status: "connected" },
        recentWebhooks: recentWebhooks,
      },
    });
  })
);
