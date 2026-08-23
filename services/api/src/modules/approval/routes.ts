import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth/authMiddleware";
import { requireRole, franchiseScope } from "../../lib/rbac";
import { asyncHandler } from "../../lib/asyncHandler";
import { decideApproval, listApprovals } from "./approvalService";

export const approvalRouter = Router();
approvalRouter.use(requireAuth);

approvalRouter.get(
  "/",
  requireRole("FINANCE_ANALYST", "FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN", "AUDITOR"),
  asyncHandler(async (req, res) => {
    const rows = await listApprovals(franchiseScope(req.user!));
    res.json({ data: rows });
  })
);

const decisionSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT", "HOLD", "INFO_REQUESTED"]),
  comments: z.string().optional(),
});

approvalRouter.post(
  "/:id/decision",
  requireRole("FINANCE_APPROVER", "FINANCE_MANAGER", "CORPORATE_ADMIN"),
  asyncHandler(async (req, res) => {
    const input = decisionSchema.parse(req.body);
    await decideApproval({
      approvalId: req.params.id,
      decision: input.decision,
      actor: req.user!,
      comments: input.comments,
      correlationId: req.correlationId,
      ip: req.ip,
    });
    res.json({ ok: true });
  })
);
