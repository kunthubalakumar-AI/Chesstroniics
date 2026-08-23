import { pool } from "../db/pool";
import { generateSettlement } from "../modules/settlement/settlementService";
import { generateReport } from "../modules/reporting/reportService";
import { sendNotification } from "../modules/notification/notificationService";
import { recordAudit } from "../lib/audit";
import { log } from "../lib/observability";

/**
 * Mirrors the Step Functions state machine in docs/sequences.md #3
 * (Validate -> Aggregate -> Calculate -> Reconcile -> Generate Reports -> Deliver Reports ->
 * Update Audit -> Notify). Each function below is written to also work as an individual Step
 * Functions task Lambda handler — `runNightlyBatch` is what EventBridge Scheduler invokes directly
 * when the whole thing runs as one Lambda, and is what the CDK Step Functions definition would call
 * step-by-step for the production orchestration.
 */

export interface BatchContext {
  businessDate: string; // YYYY-MM-DD
  exceptions: string[];
  settlementsGenerated: string[];
}

export async function stepValidate(ctx: BatchContext): Promise<void> {
  const { rows: dupes } = await pool.query(
    `SELECT franchise_id, transaction_ref, COUNT(*) FROM revenue_transaction
     WHERE transaction_ref IS NOT NULL GROUP BY franchise_id, transaction_ref HAVING COUNT(*) > 1`
  );
  for (const d of dupes) {
    await pool.query(
      `INSERT INTO exception_case (type, priority, franchise_id, description)
       VALUES ('DUPLICATE_TRANSACTION','MEDIUM',$1,$2)`,
      [d.franchise_id, `Duplicate transaction_ref ${d.transaction_ref} (${d.count} occurrences)`]
    );
    ctx.exceptions.push(`duplicate:${d.transaction_ref}`);
  }
}

export async function stepAggregate(ctx: BatchContext): Promise<{ franchiseId: string; unsettled: number }[]> {
  const { rows } = await pool.query(
    `SELECT franchise_id, COUNT(*) AS unsettled FROM revenue_transaction
     WHERE settlement_status = 'UNSETTLED' GROUP BY franchise_id`
  );
  return rows.map((r) => ({ franchiseId: r.franchise_id, unsettled: Number(r.unsettled) }));
}

function isLastDayOfMonth(dateStr: string): boolean {
  const d = new Date(dateStr + "T00:00:00Z");
  const next = new Date(d);
  next.setUTCDate(d.getUTCDate() + 1);
  return next.getUTCMonth() !== d.getUTCMonth();
}

export async function stepCalculate(ctx: BatchContext, franchisesWithRevenue: { franchiseId: string }[]): Promise<void> {
  if (!isLastDayOfMonth(ctx.businessDate)) {
    log("info", "batch_skip_settlement_generation_not_period_end", { businessDate: ctx.businessDate });
    return;
  }
  const periodStart = ctx.businessDate.slice(0, 8) + "01";
  const periodEnd = ctx.businessDate;

  for (const f of franchisesWithRevenue) {
    const { rows: loc } = await pool.query(
      `SELECT id FROM franchise_location WHERE franchise_id = $1 LIMIT 1`,
      [f.franchiseId]
    );
    if (loc.length === 0) continue;
    try {
      const settlementId = await generateSettlement(f.franchiseId, loc[0].id, periodStart, periodEnd, null);
      ctx.settlementsGenerated.push(settlementId);
    } catch (err) {
      await pool.query(
        `INSERT INTO exception_case (type, priority, franchise_id, description) VALUES ('SETTLEMENT_DISCREPANCY','HIGH',$1,$2)`,
        [f.franchiseId, `Settlement generation failed: ${String(err)}`]
      );
      ctx.exceptions.push(`settlement_generation_failed:${f.franchiseId}`);
    }
  }
}

export async function stepReconcile(): Promise<void> {
  const { rows } = await pool.query(
    `SELECT s.id FROM settlement s LEFT JOIN payment p ON p.settlement_id = s.id
     WHERE s.status = 'PAID' AND p.amount IS DISTINCT FROM s.net_settlement`
  );
  for (const r of rows) {
    await pool.query(
      `INSERT INTO exception_case (type, priority, related_object_type, related_object_id, description)
       VALUES ('SETTLEMENT_DISCREPANCY','CRITICAL','settlement',$1,'Paid amount does not match net settlement')`,
      [r.id]
    );
  }
}

export async function stepGenerateAndDeliverReports(ctx: BatchContext): Promise<void> {
  const { rows: franchises } = await pool.query(`SELECT id, name FROM franchise WHERE status = 'ACTIVE'`);
  for (const f of franchises) {
    const { id } = await generateReport("DAILY_FINANCIAL", "CSV", f.id, ctx.businessDate, ctx.businessDate);
    const { rows: owners } = await pool.query(
      `SELECT u.email FROM franchise_owner fo JOIN app_user u ON u.id = fo.user_id WHERE fo.franchise_id = $1`,
      [f.id]
    );
    for (const o of owners) {
      await sendNotification(null, o.email, "REPORT_AVAILABLE", {
        franchiseName: f.name,
        date: ctx.businessDate,
        reportId: id,
      });
    }
  }
}

export async function stepNotifyGeneratedSettlements(ctx: BatchContext): Promise<void> {
  for (const settlementId of ctx.settlementsGenerated) {
    const { rows } = await pool.query(
      `SELECT s.*, f.name AS franchise_name FROM settlement s JOIN franchise f ON f.id = s.franchise_id WHERE s.id = $1`,
      [settlementId]
    );
    if (rows.length === 0) continue;
    const settlement = rows[0];
    const { rows: owners } = await pool.query(
      `SELECT u.email FROM franchise_owner fo JOIN app_user u ON u.id = fo.user_id WHERE fo.franchise_id = $1`,
      [settlement.franchise_id]
    );
    for (const o of owners) {
      await sendNotification(null, o.email, "SETTLEMENT_AWAITING_APPROVAL", {
        franchiseName: settlement.franchise_name,
        settlementNumber: settlement.settlement_number,
      });
    }
  }
}

export async function runNightlyBatch(businessDate: string): Promise<void> {
  const { rows: batchRows } = await pool.query(
    `INSERT INTO batch_run (run_date, status) VALUES ($1,'RUNNING')
     ON CONFLICT (run_date) DO UPDATE SET status = 'RUNNING', started_at = now(), steps_completed = '{}', error = NULL
     RETURNING id`,
    [businessDate]
  );
  const batchRunId = batchRows[0].id;
  const ctx: BatchContext = { businessDate, exceptions: [], settlementsGenerated: [] };
  const completed: string[] = [];

  try {
    await stepValidate(ctx);
    completed.push("VALIDATE");

    const withRevenue = await stepAggregate(ctx);
    completed.push("AGGREGATE");

    await stepCalculate(ctx, withRevenue);
    completed.push("CALCULATE");

    await stepReconcile();
    completed.push("RECONCILE");

    await stepGenerateAndDeliverReports(ctx);
    completed.push("GENERATE_AND_DELIVER_REPORTS");

    await stepNotifyGeneratedSettlements(ctx);
    completed.push("NOTIFY");

    await recordAudit({
      actor: null,
      action: "BATCH_COMPLETED",
      objectType: "batch_run",
      objectId: batchRunId,
      newValue: { businessDate, settlementsGenerated: ctx.settlementsGenerated.length, exceptions: ctx.exceptions.length },
    });
    completed.push("UPDATE_AUDIT");

    await pool.query(
      `UPDATE batch_run SET status = $1, steps_completed = $2, finished_at = now() WHERE id = $3`,
      [ctx.exceptions.length > 0 ? "PARTIAL" : "SUCCEEDED", completed, batchRunId]
    );
    log("info", "nightly_batch_succeeded", { businessDate, completed, exceptions: ctx.exceptions.length });
  } catch (err) {
    await pool.query(`UPDATE batch_run SET status = 'FAILED', steps_completed = $1, error = $2, finished_at = now() WHERE id = $3`, [
      completed,
      String(err),
      batchRunId,
    ]);
    await pool.query(
      `INSERT INTO exception_case (type, priority, description) VALUES ('FAILED_NIGHTLY_PROCESS','CRITICAL',$1)`,
      [String(err)]
    );
    log("error", "nightly_batch_failed", { businessDate, completed, error: String(err) });
    throw err;
  }
}
