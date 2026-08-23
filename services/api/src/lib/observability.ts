import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      correlationId: string;
    }
  }
}

/** Propagates or generates X-Correlation-Id and logs every request without sensitive payload values. */
export function correlationMiddleware(req: Request, res: Response, next: NextFunction) {
  const correlationId = (req.header("X-Correlation-Id") as string) || randomUUID();
  req.correlationId = correlationId;
  res.setHeader("X-Correlation-Id", correlationId);
  const start = Date.now();
  res.on("finish", () => {
    log("info", "http_request", {
      correlationId,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Date.now() - start,
    });
  });
  next();
}

export function log(level: "info" | "warn" | "error", event: string, fields: Record<string, unknown> = {}) {
  // Structured JSON logging -> CloudWatch Logs in production. Never log secrets, tokens, or full
  // account numbers; only pass masked/opaque identifiers into `fields`.
  console.log(JSON.stringify({ level, event, timestamp: new Date().toISOString(), ...fields }));
}
