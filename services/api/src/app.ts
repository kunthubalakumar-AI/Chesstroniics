import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { config } from "./config";
import { correlationMiddleware, log } from "./lib/observability";
import { AppError } from "./lib/errors";
import { authRouter } from "./modules/auth/routes";
import { franchiseRouter } from "./modules/franchise/routes";
import { revenueRouter } from "./modules/revenue/routes";
import { royaltyRouter } from "./modules/royalty/routes";
import { settlementRouter } from "./modules/settlement/routes";
import { approvalRouter } from "./modules/approval/routes";
import { paymentRouter } from "./modules/payment/routes";
import { bankingRouter } from "./modules/banking/routes";
import { webhooksRouter } from "./modules/webhooks/routes";
import { reportingRouter } from "./modules/reporting/routes";
import { reconciliationRouter } from "./modules/reconciliation/routes";
import { exceptionsRouter } from "./modules/exceptions/routes";
import { analyticsRouter } from "./modules/analytics/routes";
import { auditRouter } from "./modules/audit/routes";
import { adminRouter } from "./modules/admin/routes";
import { studentsRouter, playersRouter, tournamentsRouter, classesRouter } from "./modules/operations/routes";

export function createApp() {
  const app = express();

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
  }));
  app.use(cors({ origin: config.webAppOrigin, credentials: true }));
  app.use(correlationMiddleware);

  // Stripe webhooks need the raw body for signature verification; mount BEFORE the global JSON
  // parser so the request stream reaches express.raw() unconsumed (see modules/webhooks/routes.ts).
  app.use("/api/webhooks", webhooksRouter);

  app.use(express.json({ limit: "1mb" }));

  const apiLimiter = rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false });
  app.use("/api", apiLimiter);

  app.get("/health", (_req, res) => res.json({ status: "ok" }));

  app.use("/api/auth", authRouter);
  app.use("/api/franchises", franchiseRouter);
  app.use("/api/revenue", revenueRouter);
  app.use("/api/royalty-rules", royaltyRouter);
  app.use("/api/settlements", settlementRouter);
  app.use("/api/approvals", approvalRouter);
  app.use("/api/payments", paymentRouter);
  app.use("/api/banking", bankingRouter);
  app.use("/api/reports", reportingRouter);
  app.use("/api/reconciliation", reconciliationRouter);
  app.use("/api/exceptions", exceptionsRouter);
  app.use("/api/analytics", analyticsRouter);
  app.use("/api/audit", auditRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/students", studentsRouter);
  app.use("/api/players", playersRouter);
  app.use("/api/classes", classesRouter);
  app.use("/api/tournaments", tournamentsRouter);

  app.use((req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: `No route for ${req.method} ${req.path}` } });
  });

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof AppError) {
      if (err.status >= 500) log("error", "app_error", { code: err.code, message: err.message, correlationId: req.correlationId });
      return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    }
    log("error", "unhandled_error", { error: String(err), correlationId: req.correlationId });
    res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred" } });
  });

  return app;
}
