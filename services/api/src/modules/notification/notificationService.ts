import { pool } from "../../db/pool";
import { sesClient } from "../../integrations/ses";
import { config } from "../../config";
import type { NotificationTemplate } from "@chesstronics/shared";

const SUBJECTS: Record<NotificationTemplate, (m: Record<string, string>) => string> = {
  WELCOME: () => "Welcome to Chesstronics Franchise Analytics",
  BANK_LINKED: (m) => `Bank account linked for ${m.franchiseName}`,
  BANK_VERIFIED: (m) => `Bank verification successful — ${m.franchiseName}`,
  BANK_VERIFICATION_PROBLEM: (m) => `Action needed: bank verification issue — ${m.franchiseName}`,
  SETTLEMENT_GENERATED: (m) => `Settlement ${m.settlementNumber} generated for ${m.franchiseName}`,
  SETTLEMENT_AWAITING_APPROVAL: (m) => `Settlement ${m.settlementNumber} awaiting your approval`,
  SETTLEMENT_APPROVED: (m) => `Settlement ${m.settlementNumber} approved`,
  PAYMENT_INITIATED: (m) => `Payment initiated for settlement ${m.settlementNumber}`,
  PAYMENT_COMPLETED: (m) => `Payment completed for settlement ${m.settlementNumber}`,
  PAYMENT_FAILED: (m) => `Payment failed for settlement ${m.settlementNumber}`,
  ADJUSTMENT_REQUESTED: (m) => `Adjustment requested on settlement ${m.settlementNumber}`,
  SETTLEMENT_DISPUTED: (m) => `Settlement ${m.settlementNumber} disputed`,
  REPORT_AVAILABLE: (m) => `Chesstronics Daily Franchise Report – ${m.franchiseName} – ${m.date}`,
};

/**
 * Queues + sends a templated notification via the SES adapter, and always writes a `notification`
 * row first so delivery status is auditable even if the SES call fails.
 */
export async function sendNotification(
  userId: string | null,
  recipient: string,
  template: NotificationTemplate,
  metadata: Record<string, string> = {},
  bodyText?: string
): Promise<void> {
  const subject = SUBJECTS[template](metadata);
  const { rows } = await pool.query(
    `INSERT INTO notification (user_id, template, recipient, subject, status, metadata)
     VALUES ($1,$2,$3,$4,'QUEUED',$5) RETURNING id`,
    [userId, template, recipient, subject, JSON.stringify(metadata)]
  );

  try {
    await sesClient.sendEmail({
      to: recipient,
      subject,
      bodyText: bodyText ?? `${subject}\n\nLog in at analytics.chesstronics.com to view details.`,
    });
    await pool.query(`UPDATE notification SET status = 'SENT', sent_at = now() WHERE id = $1`, [rows[0].id]);
  } catch {
    await pool.query(`UPDATE notification SET status = 'FAILED' WHERE id = $1`, [rows[0].id]);
  }
}

export function fromAddress(): string {
  return config.ses.fromAddress;
}
