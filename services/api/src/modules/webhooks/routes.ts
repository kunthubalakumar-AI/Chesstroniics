import { Router } from "express";
import express from "express";
import { processStripeWebhook } from "./stripeWebhookHandler";
import { plaidClient } from "../../integrations/plaid";
import { asyncHandler } from "../../lib/asyncHandler";
import { log } from "../../lib/observability";

export const webhooksRouter = Router();

/**
 * Stripe requires the raw, unparsed request body to verify the signature, so this route uses
 * express.raw() instead of the global express.json() middleware applied elsewhere in server.ts.
 * Responds 200 as soon as the event is durably recorded (webhook_event) — see
 * docs/security-model.md "Webhook verification".
 */
webhooksRouter.post(
  "/stripe",
  express.raw({ type: "application/json" }),
  asyncHandler(async (req, res) => {
    const rawBody = (req.body as Buffer).toString("utf-8");
    try {
      await processStripeWebhook(rawBody, req.header("stripe-signature"), req.correlationId);
      res.status(200).json({ received: true });
    } catch (err) {
      log("error", "stripe_webhook_rejected", { error: String(err) });
      res.status(400).json({ error: "webhook processing failed" });
    }
  })
);

webhooksRouter.post(
  "/plaid",
  express.json(),
  asyncHandler(async (req, res) => {
    const verified = plaidClient.verifyWebhook(JSON.stringify(req.body), req.header("plaid-verification"));
    if (!verified) return res.status(400).json({ error: "invalid signature" });
    res.status(200).json({ received: true });
  })
);
