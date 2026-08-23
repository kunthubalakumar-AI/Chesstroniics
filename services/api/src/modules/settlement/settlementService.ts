import type { PoolClient } from "pg";
import { pool, withTransaction } from "../../db/pool";
import { calculateRoyalty, type CategoryTotals, type RoyaltyRuleVersion } from "../royalty/royaltyEngine";
import { assertValidTransition } from "./settlementStateMachine";
import { recordAudit } from "../../lib/audit";
import { ConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import type { SettlementStatus, RevenueCategoryCode } from "@chesstronics/shared";
import type { AuthenticatedUser } from "../auth/types";

async function nextSettlementNumber(client: PoolClient): Promise<string> {
  const year = new Date().getFullYear();
  const { rows } = await client.query(
    `SELECT COUNT(*) FROM settlement WHERE settlement_number LIKE $1`,
    [`SET-${year}-%`]
  );
  const seq = Number(rows[0].count) + 1;
  return `SET-${year}-${String(seq).padStart(6, "0")}`;
}

async function loadApplicableRoyaltyRuleVersion(
  client: PoolClient,
  franchiseId: string,
  asOfDate: string
): Promise<RoyaltyRuleVersion & { rowId: string }> {
  const { rows } = await client.query(
    `SELECT v.* FROM royalty_rule_version v
     JOIN royalty_rule r ON r.id = v.royalty_rule_id
     WHERE (r.franchise_id = $1 OR r.franchise_id IS NULL)
       AND v.effective_date <= $2
       AND (v.expiration_date IS NULL OR v.expiration_date >= $2)
     ORDER BY (r.franchise_id IS NOT NULL) DESC, v.effective_date DESC, v.version DESC
     LIMIT 1`,
    [franchiseId, asOfDate]
  );
  if (rows.length === 0) {
    throw new ValidationError("No applicable royalty rule version found for this franchise/period");
  }
  const r = rows[0];
  return {
    rowId: r.id,
    id: r.id,
    version: r.version,
    royaltyPercentage: Number(r.royalty_percentage),
    minRoyalty: Number(r.min_royalty),
    fixedRoyalty: r.fixed_royalty != null ? Number(r.fixed_royalty) : null,
    categoryOverrides: r.category_overrides ?? {},
    processingFeePct: Number(r.processing_fee_pct),
    marketingFeePct: Number(r.marketing_fee_pct),
    promoWaiver: r.promo_waiver,
  };
}

/**
 * Generates (or regenerates, if in DRAFT/MANUAL_REVIEW) a settlement for one franchise/period by
 * aggregating unsettled revenue_transaction rows, applying the currently-effective royalty rule
 * version, and persisting the result. Called by the nightly batch (system actor = null) and, for
 * manual recalculation after a dispute, by a Finance Analyst.
 */
export async function generateSettlement(
  franchiseId: string,
  locationId: string,
  periodStart: string,
  periodEnd: string,
  actor: AuthenticatedUser | null
): Promise<string> {
  return withTransaction(async (client) => {
    const { rows: txRows } = await client.query(
      `SELECT category_code, SUM(gross_amount) AS gross, SUM(refund_amount) AS refunds, SUM(discount_amount) AS discounts
       FROM revenue_transaction
       WHERE franchise_id = $1 AND transaction_date BETWEEN $2 AND $3 AND settlement_status = 'UNSETTLED'
       GROUP BY category_code`,
      [franchiseId, periodStart, periodEnd]
    );

    if (txRows.length === 0) {
      throw new ValidationError("No unsettled revenue transactions found for this period");
    }

    const categoryTotals: CategoryTotals[] = txRows.map((r) => ({
      category: r.category_code as RevenueCategoryCode,
      gross: Number(r.gross),
      refunds: Number(r.refunds),
      discounts: Number(r.discounts),
    }));

    const ruleVersion = await loadApplicableRoyaltyRuleVersion(client, franchiseId, periodEnd);
    const result = calculateRoyalty({ categoryTotals, ruleVersion });

    const { rows: bankRows } = await client.query(
      `SELECT id FROM bank_account WHERE franchise_id = $1 AND status = 'ACTIVE' ORDER BY connected_at DESC LIMIT 1`,
      [franchiseId]
    );

    const settlementNumber = await nextSettlementNumber(client);
    const { rows: settlementRows } = await client.query(
      `INSERT INTO settlement
        (settlement_number, franchise_id, location_id, period_start, period_end, gross_revenue, eligible_revenue,
         refund_amount, discount_amount, processing_fee, royalty_rate, royalty_amount, marketing_fee,
         adjustment_amount, net_settlement, bank_account_id, royalty_rule_version_id, status, generated_at, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'GENERATED', now(), $18)
       RETURNING *`,
      [
        settlementNumber,
        franchiseId,
        locationId,
        periodStart,
        periodEnd,
        result.grossRevenue,
        result.eligibleRevenue,
        result.refundAmount,
        result.discountAmount,
        result.processingFee,
        result.royaltyRate,
        result.royaltyAmount,
        result.marketingFee,
        result.adjustmentAmount,
        result.netSettlement,
        bankRows[0]?.id ?? null,
        ruleVersion.rowId,
        actor?.id ?? null,
      ]
    );
    const settlement = settlementRows[0];

    for (const item of result.lineItems) {
      await client.query(
        `INSERT INTO settlement_line_item (settlement_id, category_code, gross_amount, refund_amount, discount_amount, net_amount)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [settlement.id, item.category, item.gross, item.refunds, item.discounts, item.net]
      );
    }

    await client.query(
      `UPDATE revenue_transaction SET settlement_id = $1, settlement_status = 'SETTLED'
       WHERE franchise_id = $2 AND transaction_date BETWEEN $3 AND $4 AND settlement_status = 'UNSETTLED'`,
      [settlement.id, franchiseId, periodStart, periodEnd]
    );

    if (bankRows.length === 0) {
      await client.query(`UPDATE settlement SET status = 'BANK_VERIFICATION_REQUIRED' WHERE id = $1`, [settlement.id]);
    } else {
      await client.query(`UPDATE settlement SET status = 'PENDING_REVIEW' WHERE id = $1`, [settlement.id]);
    }

    await recordAudit(
      {
        actor,
        action: "SETTLEMENT_GENERATED",
        objectType: "settlement",
        objectId: settlement.id,
        newValue: { ...settlement, lineItems: result.lineItems },
      },
      client
    );

    return settlement.id as string;
  });
}

interface TransitionOptions {
  settlementId: string;
  toStatus: SettlementStatus;
  actor: AuthenticatedUser;
  comments?: string;
  correlationId?: string;
  ip?: string | null;
}

/**
 * Central place every settlement status change flows through. Enforces the state machine and the
 * maker-checker rule (the user who created/last modified a settlement can never be the one to give
 * FINANCE_APPROVED) and always writes an audit_event.
 */
export async function transitionSettlement(opts: TransitionOptions): Promise<Record<string, unknown>> {
  return withTransaction(async (client) => {
    const { rows } = await client.query(`SELECT * FROM settlement WHERE id = $1 FOR UPDATE`, [opts.settlementId]);
    if (rows.length === 0) throw new NotFoundError("Settlement not found");
    const settlement = rows[0];
    const from = settlement.status as SettlementStatus;

    assertValidTransition(from, opts.toStatus);

    if (opts.toStatus === "FINANCE_APPROVED" || opts.toStatus === "FRANCHISE_APPROVED") {
      if (settlement.created_by === opts.actor.id || settlement.updated_by === opts.actor.id) {
        throw new ConflictError("Maker-checker violation: you cannot approve a settlement you created or modified");
      }
    }

    const timestampColumn: Record<string, string> = {
      FRANCHISE_APPROVED: "franchise_approved_at",
      FINANCE_APPROVED: "finance_approved_at",
      PAYMENT_INITIATED: "payment_initiated_at",
      PAID: "paid_at",
    };
    const col = timestampColumn[opts.toStatus];

    const { rows: updated } = await client.query(
      `UPDATE settlement SET status = $1, updated_by = $2, version = version + 1, updated_at = now()
       ${col ? `, ${col} = now()` : ""}
       WHERE id = $3 RETURNING *`,
      [opts.toStatus, opts.actor.id, opts.settlementId]
    );

    await recordAudit(
      {
        actor: opts.actor,
        action: `SETTLEMENT_${opts.toStatus}`,
        objectType: "settlement",
        objectId: opts.settlementId,
        oldValue: { status: from },
        newValue: { status: opts.toStatus, comments: opts.comments },
        correlationId: opts.correlationId,
        ip: opts.ip,
      },
      client
    );

    return updated[0];
  });
}
