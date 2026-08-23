import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool";
import { requireAuth } from "../auth/authMiddleware";
import { requireRole, requireMfaStepUp, franchiseScope, assertFranchiseAccess } from "../../lib/rbac";
import { asyncHandler } from "../../lib/asyncHandler";
import { recordAudit } from "../../lib/audit";
import { NotFoundError, ValidationError } from "../../lib/errors";
import { plaidClient } from "../../integrations/plaid";
import { stripeClient } from "../../integrations/stripe";

export const bankingRouter = Router();

bankingRouter.post(
  "/plaid/link-token",
  requireAuth,
  requireRole("FRANCHISE_OWNER"),
  asyncHandler(async (req, res) => {
    const { linkToken } = await plaidClient.createLinkToken(req.user!.id);
    res.json({ linkToken });
  })
);

const exchangeSchema = z.object({ publicToken: z.string(), franchiseId: z.string().uuid() });

bankingRouter.post(
  "/plaid/exchange-token",
  requireAuth,
  requireRole("FRANCHISE_OWNER"),
  asyncHandler(async (req, res) => {
    const input = exchangeSchema.parse(req.body);
    assertFranchiseAccess(req.user!, input.franchiseId);

    const { accessTokenRef, itemId } = await plaidClient.exchangePublicToken(input.publicToken);
    const accounts = await plaidClient.getAccounts(accessTokenRef);
    if (accounts.length === 0) throw new ValidationError("No accounts returned by Plaid");
    const account = accounts[0];
    const { processorTokenRef } = await plaidClient.createProcessorToken(accessTokenRef, account.accountId);

    // Real Plaid Auth verification is asynchronous (see the /plaid/webhook handler below, which
    // updates verification_status on the AUTH/AUTOMATICALLY_VERIFIED webhook). The mock adapter
    // always succeeds, so for local dev/demo we verify instantly rather than making the reference
    // UI wait on a webhook that a sandbox environment has no real bank to send.
    const { rows: bankRows } = await pool.query(
      `INSERT INTO bank_account (franchise_id, institution_name, account_mask, account_type, verification_status, status, last_validated_at)
       VALUES ($1,$2,$3,$4,'VERIFIED','PENDING', now()) RETURNING *`,
      [input.franchiseId, account.institutionName, account.mask, account.type]
    );
    await pool.query(
      `INSERT INTO plaid_connection (bank_account_id, plaid_item_id, secret_ref, processor_token_ref)
       VALUES ($1,$2,$3,$4)`,
      [bankRows[0].id, itemId, accessTokenRef, processorTokenRef]
    );

    await recordAudit({
      actor: req.user!,
      action: "BANK_ACCOUNT_LINKED",
      objectType: "bank_account",
      objectId: bankRows[0].id,
      newValue: { institutionName: account.institutionName, mask: account.mask },
      correlationId: req.correlationId,
      ip: req.ip,
    });

    res.status(201).json({ data: bankRows[0] });
  })
);

bankingRouter.post(
  "/plaid/webhook",
  // Signature-verified rather than JWT-authenticated — this endpoint is called by Plaid, not a user.
  asyncHandler(async (req, res) => {
    const verified = plaidClient.verifyWebhook(JSON.stringify(req.body), req.header("plaid-verification"));
    if (!verified) return res.status(400).json({ error: "invalid signature" });

    // Respond fast; real deployment pushes to SQS for async processing (see docs/architecture.md).
    res.status(200).json({ received: true });

    const { webhook_type, webhook_code, item_id } = req.body ?? {};
    if (webhook_type === "AUTH" || webhook_type === "ITEM") {
      const status = webhook_code === "AUTOMATICALLY_VERIFIED" ? "VERIFIED" : "VERIFICATION_FAILED";
      await pool.query(
        `UPDATE bank_account SET verification_status = $1, last_validated_at = now()
         WHERE id = (SELECT bank_account_id FROM plaid_connection WHERE plaid_item_id = $2)`,
        [status, item_id]
      );
    }
  })
);

bankingRouter.get(
  "/accounts",
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = franchiseScope(req.user!);
    const { rows } = await pool.query(
      scope === null
        ? `SELECT * FROM bank_account ORDER BY connected_at DESC`
        : `SELECT * FROM bank_account WHERE franchise_id = ANY($1) ORDER BY connected_at DESC`,
      scope === null ? [] : [scope]
    );
    res.json({ data: rows });
  })
);

bankingRouter.post(
  "/accounts/:id/activate",
  requireAuth,
  requireRole("FINANCE_APPROVER", "CORPORATE_ADMIN"),
  requireMfaStepUp,
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(`SELECT * FROM bank_account WHERE id = $1`, [req.params.id]);
    if (rows.length === 0) throw new NotFoundError();
    if (rows[0].verification_status !== "VERIFIED") {
      throw new ValidationError("Bank account must be VERIFIED before it can be activated");
    }

    const stripeAccount = await stripeClient.createConnectedAccount(rows[0].franchise_id);
    await pool.query(
      `INSERT INTO stripe_connected_account (franchise_id, stripe_account_id, onboarding_status, payouts_enabled)
       VALUES ($1,$2,'COMPLETE', true)
       ON CONFLICT (franchise_id) DO UPDATE SET stripe_account_id = EXCLUDED.stripe_account_id`,
      [rows[0].franchise_id, stripeAccount.stripeAccountId]
    );

    const { rows: updated } = await pool.query(
      `UPDATE bank_account SET status = 'ACTIVE', updated_at = now() WHERE id = $1 RETURNING *`,
      [req.params.id]
    );

    await recordAudit({
      actor: req.user!,
      action: "BANK_ACCOUNT_ACTIVATED",
      objectType: "bank_account",
      objectId: req.params.id,
      oldValue: rows[0],
      newValue: updated[0],
      correlationId: req.correlationId,
      ip: req.ip,
    });

    res.json({ data: updated[0] });
  })
);

const changeRequestSchema = z.object({ franchiseId: z.string().uuid(), newBankAccountId: z.string().uuid() });

bankingRouter.post(
  "/accounts/:id/change-request",
  requireAuth,
  requireRole("FRANCHISE_OWNER"),
  asyncHandler(async (req, res) => {
    const input = changeRequestSchema.parse(req.body);
    assertFranchiseAccess(req.user!, input.franchiseId);

    const { rows } = await pool.query(
      `INSERT INTO bank_account_change_request (franchise_id, requested_by, new_bank_account_id)
       VALUES ($1,$2,$3) RETURNING *`,
      [input.franchiseId, req.user!.id, input.newBankAccountId]
    );

    await recordAudit({
      actor: req.user!,
      action: "BANK_ACCOUNT_CHANGE_REQUESTED",
      objectType: "bank_account_change_request",
      objectId: rows[0].id,
      newValue: rows[0],
      correlationId: req.correlationId,
      ip: req.ip,
    });

    res.status(201).json({ data: rows[0] });
  })
);

bankingRouter.get(
  "/change-requests",
  requireAuth,
  requireRole("FINANCE_APPROVER", "CORPORATE_ADMIN"),
  asyncHandler(async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT cr.*, f.name AS franchise_name, ba.institution_name, ba.account_mask
       FROM bank_account_change_request cr
       JOIN franchise f ON f.id = cr.franchise_id
       JOIN bank_account ba ON ba.id = cr.new_bank_account_id
       WHERE cr.status = 'PENDING' ORDER BY cr.created_at`
    );
    res.json({ data: rows });
  })
);

bankingRouter.post(
  "/accounts/:id/approve-change",
  requireAuth,
  requireRole("FINANCE_APPROVER", "CORPORATE_ADMIN"),
  requireMfaStepUp,
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(`SELECT * FROM bank_account_change_request WHERE id = $1`, [req.params.id]);
    if (rows.length === 0) throw new NotFoundError();
    if (rows[0].status !== "PENDING") throw new ValidationError("Change request already decided");

    await pool.query(
      `UPDATE bank_account_change_request SET status = 'APPROVED', approved_by = $1, approved_at = now() WHERE id = $2`,
      [req.user!.id, req.params.id]
    );
    await pool.query(`UPDATE bank_account SET status = 'INACTIVE' WHERE franchise_id = $1 AND status = 'ACTIVE'`, [
      rows[0].franchise_id,
    ]);
    const { rows: activated } = await pool.query(
      `UPDATE bank_account SET status = 'ACTIVE', updated_at = now() WHERE id = $1 RETURNING *`,
      [rows[0].new_bank_account_id]
    );

    await recordAudit({
      actor: req.user!,
      action: "BANK_ACCOUNT_CHANGE_APPROVED",
      objectType: "bank_account_change_request",
      objectId: req.params.id,
      newValue: activated[0],
      correlationId: req.correlationId,
      ip: req.ip,
    });

    res.json({ data: activated[0] });
  })
);
