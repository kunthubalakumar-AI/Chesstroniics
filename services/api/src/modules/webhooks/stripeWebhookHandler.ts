import crypto from "node:crypto";
import { pool, withTransaction } from "../../db/pool";
import { stripeClient } from "../../integrations/stripe";
import { recordAudit } from "../../lib/audit";
import { log } from "../../lib/observability";
import { STRIPE_PAYOUT_STATUS_MAP } from "@chesstronics/shared";

/**
 * Processes one verified Stripe webhook event idempotently. In production the handler in
 * modules/webhooks/routes.ts returns 200 immediately after signature verification + recording the
 * webhook_event row, then an SQS-consumed Lambda calls this function asynchronously (see
 * docs/architecture.md, docs/security-model.md #Webhook verification). For this reference
 * implementation the same function is invoked inline for simplicity; the idempotency ledger and
 * business logic are identical either way.
 */
export async function processStripeWebhook(rawBody: string, signatureHeader: string | undefined, correlationId: string) {
  const event = stripeClient.constructWebhookEvent(rawBody, signatureHeader);
  const payloadHash = crypto.createHash("sha256").update(rawBody).digest("hex");

  const inserted = await pool.query(
    `INSERT INTO webhook_event (provider, event_id, event_type, payload_hash, correlation_id, processing_status)
     VALUES ('STRIPE',$1,$2,$3,$4,'PROCESSING')
     ON CONFLICT (provider, event_id) DO NOTHING RETURNING id`,
    [event.id, event.type, payloadHash, correlationId]
  );

  if (inserted.rows.length === 0) {
    log("info", "stripe_webhook_duplicate_ignored", { eventId: event.id, type: event.type });
    return; // already processed or currently processing — idempotent no-op
  }

  try {
    await handleEvent(event);
    await pool.query(
      `UPDATE webhook_event SET processing_status = 'PROCESSED', processed_at = now() WHERE provider='STRIPE' AND event_id = $1`,
      [event.id]
    );
  } catch (err) {
    await pool.query(
      `UPDATE webhook_event SET processing_status = 'FAILED', retry_count = retry_count + 1 WHERE provider='STRIPE' AND event_id = $1`,
      [event.id]
    );
    log("error", "stripe_webhook_processing_failed", { eventId: event.id, error: String(err) });
    throw err;
  }
}

async function handleEvent(event: { type: string; data: Record<string, unknown> }) {
  const object = (event.data as any).object;
  const transferId: string | undefined = object.transfer_id;
  if (!transferId) return;

  const { rows: payments } = await pool.query(`SELECT * FROM payment WHERE stripe_transfer_id = $1`, [transferId]);
  if (payments.length === 0) {
    log("warn", "stripe_webhook_unmatched_transfer", { transferId, type: event.type });
    return;
  }
  const payment = payments[0];

  await withTransaction(async (client) => {
    await client.query(`INSERT INTO payment_event (payment_id, event_type, payload) VALUES ($1,$2,$3)`, [
      payment.id,
      event.type,
      JSON.stringify(event.data),
    ]);

    if (event.type === "payout.created") {
      await client.query(`UPDATE payment SET status = 'INITIATED', stripe_payout_id = $1 WHERE id = $2`, [
        object.id,
        payment.id,
      ]);
    } else if (event.type === "payout.updated") {
      const status = STRIPE_PAYOUT_STATUS_MAP[object.status as string] ?? "PROCESSING";
      await client.query(`UPDATE payment SET status = $1 WHERE id = $2`, [status, payment.id]);
      await client.query(`UPDATE settlement SET status = 'PROCESSING' WHERE id = $1 AND status = 'PAYMENT_INITIATED'`, [
        payment.settlement_id,
      ]);
    } else if (event.type === "payout.paid") {
      await client.query(`UPDATE payment SET status = 'PAID' WHERE id = $1`, [payment.id]);
      await client.query(`UPDATE settlement SET status = 'PAID', paid_at = now() WHERE id = $1`, [payment.settlement_id]);
      await recordAudit(
        { actor: null, action: "PAYMENT_COMPLETED", objectType: "payment", objectId: payment.id, newValue: object },
        client
      );
    } else if (event.type === "payout.failed") {
      await client.query(`UPDATE payment SET status = 'FAILED' WHERE id = $1`, [payment.id]);
      await client.query(`UPDATE settlement SET status = 'PAYMENT_FAILED' WHERE id = $1`, [payment.settlement_id]);
      await client.query(
        `INSERT INTO exception_case (type, priority, franchise_id, related_object_type, related_object_id, description)
         VALUES ('PAYMENT_FAILURE','HIGH',$1,'payment',$2,$3)`,
        [payment.franchise_id, payment.id, object.failure_message ?? "Payout failed"]
      );
      await recordAudit(
        { actor: null, action: "PAYMENT_FAILED", objectType: "payment", objectId: payment.id, newValue: object },
        client
      );
    }
  });
}
