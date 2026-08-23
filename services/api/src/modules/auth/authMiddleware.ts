import type { NextFunction, Request, Response } from "express";
import { verifyAccessToken } from "./mockCognito";
import { UnauthorizedError } from "../../lib/errors";

/**
 * In production, API Gateway's Cognito JWT Authorizer validates the token before the request ever
 * reaches Lambda, and this middleware would simply trust the forwarded/verified claims. Running the
 * same JWT verification here keeps local `npm run dev` and the Lambda deployment behaviorally
 * identical.
 */
export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return next(new UnauthorizedError("Missing bearer token"));
  }
  try {
    req.user = verifyAccessToken(header.slice("Bearer ".length));
    next();
  } catch {
    next(new UnauthorizedError("Invalid or expired token"));
  }
}
