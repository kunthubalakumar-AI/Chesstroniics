import type { PoolClient } from "pg";
import { pool, withTransaction } from "../../db/pool";
import { recordAudit } from "../../lib/audit";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../lib/errors";
import { transitionSettlement } from "../settlement/settlementService";
import type { AuthenticatedUser } from "../auth/types";
import type { Role } from "@chesstronics/shared";

/**
 * Looks up the configurable approval_rule matching a settlement amount and returns the ordered list
 * of roles that must each approve before the settlement can proceed to FINANCE_APPROVED. Thresholds
 * are never hard-coded — Corporate Admin edits approval_rule via Administration > Approval Rules.
 */
async function resolveRequiredRoles(client: PoolClient, amount: number): Promise<{ ruleId: string; roles: Role[] }> {
  const { rows } = await client.query(
    `SELECT * FROM approval_rule
     WHERE min_amount <= $1 AND (max_amount IS NULL OR max_amount >= $1)
     ORDER BY min_amount DESC LIMIT 1`,
    [amount]
  );
  if (rows.length === 0) {
    throw new ValidationError("No approval rule configured for this settlement amount band");
  }
  return { ruleId: rows[0].id, roles: rows[0].required_roles as Role[] };
}

/** Called once a settlement has FRANCHISE_APPROVED — creates the finance-side maker-checker chain. */
export async function createApprovalChain(settlementId: string, amount: number, client: PoolClient): Promise<void> {
  const { ruleId, roles } = await resolveRequiredRoles(client, amount);
  for (const role of roles) {
    await client.query(
      `INSERT INTO approval (settlement_id, approval_rule_id, step, status) VALUES ($1,$2,$3,'PENDING')`,
      [settlementId, ruleId, role]
    );
  }
}

export interface ApprovalDecisionInput {
  approvalId: string;
  decision: "APPROVE" | "REJECT" | "HOLD" | "INFO_REQUESTED";
  actor: AuthenticatedUser;
  comments?: string;
  correlationId?: string;
  ip?: string | null;
}

const DECISION_STATUS: Record<ApprovalDecisionInput["decision"], string> = {
  APPROVE: "APPROVED",
  REJECT: "REJECTED",
  HOLD: "ON_HOLD",
  INFO_REQUESTED: "INFO_REQUESTED",
};

/**
 * Records one approver's decision on one step of the chain. Enforces maker-checker (the settlement's
 * creator/last-modifier cannot decide) and role match (only a user holding the step's required role
 * may act on it). When the final required step is approved, promotes the settlement to
 * FINANCE_APPROVED (and READY_FOR_PAYMENT once the bank account is verified/active).
 */
export async function decideApproval(input: ApprovalDecisionInput): Promise<void> {
  await withTransaction(async (client) => {
    const { rows } = await client.query(`SELECT * FROM approval WHERE id = $1 FOR UPDATE`, [input.approvalId]);
    if (rows.length === 0) throw new NotFoundError("Approval step not found");
    const approval = rows[0];
    if (approval.status !== "PENDING") throw new ConflictError("This approval step has already been decided");

    if (!input.actor.roles.includes(approval.step as Role)) {
      throw new ForbiddenError(`This step requires role ${approval.step}`);
    }

    const { rows: settlementRows } = await client.query(`SELECT * FROM settlement WHERE id = $1 FOR UPDATE`, [
      approval.settlement_id,
    ]);
    const settlement = settlementRows[0];
    if (settlement.created_by === input.actor.id || settlement.updated_by === input.actor.id) {
      throw new ConflictError("Maker-checker violation: you cannot approve a settlement you created or modified");
    }

    await client.query(
      `UPDATE approval SET status = $1, decided_by = $2, decided_at = now(), comments = $3 WHERE id = $4`,
      [DECISION_STATUS[input.decision], input.actor.id, input.comments ?? null, input.approvalId]
    );

    await recordAudit(
      {
        actor: input.actor,
        action: `APPROVAL_${input.decision}`,
        objectType: "approval",
        objectId: input.approvalId,
        newValue: { step: approval.step, decision: input.decision, comments: input.comments },
        correlationId: input.correlationId,
        ip: input.ip,
      },
      client
    );

    if (input.decision === "REJECT") {
      await client.query(`UPDATE settlement SET status = 'REJECTED' WHERE id = $1`, [approval.settlement_id]);
      return;
    }
    if (input.decision === "HOLD") {
      await client.query(`UPDATE settlement SET status = 'ON_HOLD' WHERE id = $1`, [approval.settlement_id]);
      return;
    }
    if (input.decision !== "APPROVE") return;

    const { rows: remaining } = await client.query(
      `SELECT COUNT(*) FROM approval WHERE settlement_id = $1 AND status = 'PENDING'`,
      [approval.settlement_id]
    );

    if (Number(remaining[0].count) === 0) {
      await client.query(
        `UPDATE settlement SET status = 'FINANCE_APPROVED', finance_approved_at = now(), updated_by = $1, version = version + 1
         WHERE id = $2`,
        [input.actor.id, approval.settlement_id]
      );
      await recordAudit(
        {
          actor: input.actor,
          action: "SETTLEMENT_FINANCE_APPROVED",
          objectType: "settlement",
          objectId: approval.settlement_id,
          correlationId: input.correlationId,
          ip: input.ip,
        },
        client
      );

      const { rows: bank } = await client.query(
        `SELECT ba.status FROM settlement s JOIN bank_account ba ON ba.id = s.bank_account_id WHERE s.id = $1`,
        [approval.settlement_id]
      );
      const bankActive = bank.length > 0 && bank[0].status === "ACTIVE";
      await client.query(`UPDATE settlement SET status = $1 WHERE id = $2`, [
        bankActive ? "READY_FOR_PAYMENT" : "BANK_VERIFICATION_REQUIRED",
        approval.settlement_id,
      ]);
    }
  });
}

export async function listApprovals(scopeFranchiseIds: string[] | null) {
  const where = scopeFranchiseIds === null ? "" : "WHERE s.franchise_id = ANY($1)";
  const params = scopeFranchiseIds === null ? [] : [scopeFranchiseIds];
  const { rows } = await pool.query(
    `SELECT a.id, a.settlement_id, a.step, a.status, a.decided_by, a.decided_at, a.created_at,
            s.net_settlement AS amount, f.name AS franchise_name,
            EXTRACT(day FROM now() - a.created_at) AS age_days
     FROM approval a
     JOIN settlement s ON s.id = a.settlement_id
     JOIN franchise f ON f.id = s.franchise_id
     ${where}
     ORDER BY a.created_at DESC`,
    params
  );
  return rows;
}
