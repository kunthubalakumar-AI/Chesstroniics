import type { NextFunction, Request, Response } from "express";
import type { Role } from "@chesstronics/shared";
import { GLOBAL_VIEW_ROLES, ROLES_REQUIRING_MFA } from "@chesstronics/shared";
import { ForbiddenError, UnauthorizedError } from "./errors";
import type { AuthenticatedUser } from "../modules/auth/types";

/** Deny-by-default route guard. Use on every route; never rely on the frontend hiding a button. */
export function requireRole(...allowed: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new UnauthorizedError());
    if (!req.user.roles.some((r) => allowed.includes(r))) {
      return next(new ForbiddenError(`Requires one of: ${allowed.join(", ")}`));
    }
    next();
  };
}

/** Requires the caller's session to have completed MFA step-up (see requireStepUpMfa for per-action re-check). */
export function requireMfaStepUp(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(new UnauthorizedError());
  const needsMfa = req.user.roles.some((r) => ROLES_REQUIRING_MFA.includes(r));
  if (needsMfa && !req.user.mfaEnabled) {
    return next(new ForbiddenError("This action requires MFA to be enabled on your account"));
  }
  next();
}

export function isGlobalViewer(user: AuthenticatedUser): boolean {
  return user.roles.some((r) => GLOBAL_VIEW_ROLES.includes(r));
}

/**
 * Returns the SQL-safe list of franchise IDs a user may see, or null meaning "no restriction"
 * (global-view roles). Route handlers must apply this as a `WHERE franchise_id = ANY($scope)`
 * predicate — franchise scoping is enforced in SQL, not only in application logic.
 */
export function franchiseScope(user: AuthenticatedUser): string[] | null {
  if (isGlobalViewer(user)) return null;
  return user.franchiseIds;
}

export function assertFranchiseAccess(user: AuthenticatedUser, franchiseId: string): void {
  if (isGlobalViewer(user)) return;
  if (!user.franchiseIds.includes(franchiseId)) {
    throw new ForbiddenError("You do not have access to this franchise");
  }
}
