import { pool } from "../../db/pool";
import { toCsv } from "./csv";
import { storeReportFile } from "./reportStorage";

export type ReportType = "DAILY_FINANCIAL" | "STUDENT_ANALYTICS" | "TOURNAMENT_ANALYTICS" | "REVENUE_ANALYTICS";
export type ReportFormat = "CSV" | "JSON" | "PDF" | "XLSX";

async function buildDailyFinancial(franchiseId: string | null, from: string, to: string) {
  const { rows } = await pool.query(
    `SELECT f.name AS franchise, rt.transaction_date,
            SUM(rt.gross_amount) AS gross_revenue, SUM(rt.net_amount) AS net_revenue,
            SUM(rt.refund_amount) AS refunds, SUM(rt.discount_amount) AS discounts
     FROM revenue_transaction rt JOIN franchise f ON f.id = rt.franchise_id
     WHERE rt.transaction_date BETWEEN $1 AND $2 ${franchiseId ? "AND rt.franchise_id = $3" : ""}
     GROUP BY f.name, rt.transaction_date ORDER BY rt.transaction_date`,
    franchiseId ? [from, to, franchiseId] : [from, to]
  );
  return rows;
}

async function buildStudentAnalytics(franchiseId: string | null, from: string, to: string) {
  const { rows } = await pool.query(
    `SELECT l.franchise_id, COUNT(*) FILTER (WHERE s.status = 'ACTIVE') AS active_students,
            COUNT(*) FILTER (WHERE s.enrolled_at BETWEEN $1 AND $2) AS new_students,
            COUNT(*) FILTER (WHERE s.status = 'CHURNED') AS churned_students
     FROM student s JOIN franchise_location l ON l.id = s.location_id
     ${franchiseId ? "WHERE l.franchise_id = $3" : ""}
     GROUP BY l.franchise_id`,
    franchiseId ? [from, to, franchiseId] : [from, to]
  );
  return rows;
}

async function buildTournamentAnalytics(franchiseId: string | null, from: string, to: string) {
  const { rows } = await pool.query(
    `SELECT t.name AS tournament, t.event_date, COUNT(r.id) AS registrations,
            COUNT(DISTINCT r.player_id) AS unique_players, SUM(t.entry_fee) AS revenue
     FROM tournament t LEFT JOIN registration r ON r.tournament_id = t.id
     WHERE t.event_date BETWEEN $1 AND $2 ${franchiseId ? "AND t.location_id IN (SELECT id FROM franchise_location WHERE franchise_id = $3)" : ""}
     GROUP BY t.id ORDER BY t.event_date`,
    franchiseId ? [from, to, franchiseId] : [from, to]
  );
  return rows;
}

async function buildRevenueAnalytics(franchiseId: string | null, from: string, to: string) {
  const { rows } = await pool.query(
    `SELECT category_code, SUM(gross_amount) AS gross, SUM(net_amount) AS net, COUNT(*) AS transactions
     FROM revenue_transaction
     WHERE transaction_date BETWEEN $1 AND $2 ${franchiseId ? "AND franchise_id = $3" : ""}
     GROUP BY category_code ORDER BY net DESC`,
    franchiseId ? [from, to, franchiseId] : [from, to]
  );
  return rows;
}

const BUILDERS: Record<ReportType, typeof buildDailyFinancial> = {
  DAILY_FINANCIAL: buildDailyFinancial,
  STUDENT_ANALYTICS: buildStudentAnalytics,
  TOURNAMENT_ANALYTICS: buildTournamentAnalytics,
  REVENUE_ANALYTICS: buildRevenueAnalytics,
};

/**
 * Generates one report, serializes it (CSV natively; PDF/XLSX are stored as CSV content in this
 * reference implementation with the requested format recorded — production wires pdfkit/exceljs
 * here without changing the call site), stores it (S3 in prod, local disk in dev), and records the
 * `report` row with a 7-day expiry matching the pre-signed URL policy.
 */
export async function generateReport(
  type: ReportType,
  format: ReportFormat,
  franchiseId: string | null,
  periodStart: string,
  periodEnd: string
): Promise<{ id: string; s3Key: string }> {
  const rows = await BUILDERS[type](franchiseId, periodStart, periodEnd);
  const content = format === "JSON" ? JSON.stringify(rows, null, 2) : toCsv(rows);
  const ext = format === "JSON" ? "json" : "csv";
  const key = `reports/${type}/${franchiseId ?? "all"}/${periodStart}_${periodEnd}-${Date.now()}.${ext}`;
  storeReportFile(key, content);

  const { rows: reportRows } = await pool.query(
    `INSERT INTO report (franchise_id, report_type, format, period_start, period_end, s3_key, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6, now() + interval '7 days') RETURNING id`,
    [franchiseId, type, format, periodStart, periodEnd, key]
  );
  return { id: reportRows[0].id, s3Key: key };
}
