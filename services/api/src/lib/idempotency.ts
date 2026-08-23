import type { Request } from "express";
import { ValidationError } from "./errors";

/** Every mutating financial endpoint that can trigger money movement must supply this header. */
export function requireIdempotencyKey(req: Request): string {
  const key = req.header("Idempotency-Key");
  if (!key || key.trim().length < 8) {
    throw new ValidationError("Idempotency-Key header is required (min 8 chars) for this operation");
  }
  return key;
}
