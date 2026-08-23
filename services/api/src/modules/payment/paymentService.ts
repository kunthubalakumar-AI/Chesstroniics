import { withTransaction } from "../../db/pool";
import { stripeClient } from "../../integrations/stripe";
import { ConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import { recordAudit } from "../../lib/audit";
import type { AuthenticatedUser } from "../auth/types";

const CHESSTRONICS_CORPORATE_STRIPE_ACCOUNT = "acct_chesstronics_corporate_mock";

/**
 * Initiates the Stripe Connect transfers for an approved settlement: the franchise's net amount to
 * their connected account, and the royalty amount to the Chesstronics corporate account, separately
 * (Critical Financial Controls: no transfer without FINANCE_APPROVED, no transfer to an unverified
 * destination, idempotency required). The `payment` row tracks the franchise-facing transfer since
 * that is what Payment Center / franchise owners need to see; the royalty transfer is logged as a
 * payment_event on the same record for audit purposes.
 */
export async function initiatePayment(settlementId: string, idempotencyKey: string, actor: AuthenticatedUser) {
  return withTransaction(async (client) => {
    const { rows: existingByKey } = await client.query(`SELECT * FROM payment WHERE idempotency_key = $1`, [
      idempotencyKey,
    ]);
    if (existingByKey.length > 0) {
      return { payment: existingByKey[0], replay: true };
    }

    const { rows: settlementRows } = await client.query(`SELECT * FROM settlement WHERE id = $1 FOR UPDATE`, [
      settlementId,
    ]);
    if (settlementRows.length === 0) throw new NotFoundError("Settlement not found");
    const settlement = settlementRows[0];

    if (settlement.status !== "READY_FOR_PAYMENT") {
      throw new ValidationError(`Settlement must be READY_FOR_PAYMENT, currently ${settlement.status}`);
    }

    const { rows: existingPayment } = await client.query(
      `SELECT * FROM payment WHERE settlement_id = $1 AND status NOT IN ('FAILED')`,
      [settlementId]
    );
    if (existingPayment.length > 0) {
      throw new ConflictError("A payment has already been initiated for this settlement");
    }

    const { rows: bankRows } = await client.query(`SELECT * FROM bank_account WHERE id = $1`, [
      settlement.bank_account_id,
    ]);
    if (bankRows.length === 0 || bankRows[0].status !== "ACTIVE" || bankRows[0].verification_status !== "VERIFIED") {
      throw new ValidationError("Destination bank account is not verified/active");
    }

    const { rows: stripeAcctRows } = await client.query(
      `SELECT * FROM stripe_connected_account WHERE franchise_id = $1`,
      [settlement.franchise_id]
    );
    if (stripeAcctRows.length === 0 || !stripeAcctRows[0].payouts_enabled) {
      throw new ValidationError("Franchise Stripe Connect onboarding is incomplete; payouts not enabled");
    }

    const { rows: paymentRows } = await client.query(
      `INSERT INTO payment (settlement_id, franchise_id, amount, destination_bank_account_id, status, idempotency_key, expected_date)
       VALUES ($1,$2,$3,$4,'READY',$5, CURRENT_DATE + INTERVAL '2 days') RETURNING *`,
      [settlementId, settlement.franchise_id, settlement.net_settlement, settlement.bank_account_id, idempotencyKey]
    );
    const payment = paymentRows[0];

    const { transferId } = await stripeClient.createTransfer({
      destinationStripeAccountId: stripeAcctRows[0].stripe_account_id,
      amount: Number(settlement.net_settlement),
      currency: settlement.currency,
      idempotencyKey: `${idempotencyKey}-franchise`,
      metadata: { settlementId, kind: "franchise_net_settlement" },
    });

    await client.query(`UPDATE payment SET status = 'INITIATED', stripe_transfer_id = $1, initiated_at = now() WHERE id = $2`, [
      transferId,
      payment.id,
    ]);

    if (Number(settlement.royalty_amount) > 0) {
      const royaltyTransfer = await stripeClient.createTransfer({
        destinationStripeAccountId: CHESSTRONICS_CORPORATE_STRIPE_ACCOUNT,
        amount: Number(settlement.royalty_amount),
        currency: settlement.currency,
        idempotencyKey: `${idempotencyKey}-royalty`,
        metadata: { settlementId, kind: "chesstronics_royalty" },
      });
      await client.query(`INSERT INTO payment_event (payment_id, event_type, payload) VALUES ($1,'royalty_transfer_created',$2)`, [
        payment.id,
        JSON.stringify({ transferId: royaltyTransfer.transferId, amount: settlement.royalty_amount }),
      ]);
    }

    await client.query(`UPDATE settlement SET status = 'PAYMENT_INITIATED', payment_initiated_at = now() WHERE id = $1`, [
      settlementId,
    ]);

    await recordAudit(
      {
        actor,
        action: "PAYMENT_INITIATED",
        objectType: "payment",
        objectId: payment.id,
        newValue: { ...payment, transferId },
      },
      client
    );

    const { rows: final } = await client.query(`SELECT * FROM payment WHERE id = $1`, [payment.id]);
    return { payment: final[0], replay: false };
  });
}
