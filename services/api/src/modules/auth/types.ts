import type { Role } from "@chesstronics/shared";

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  roles: Role[];
  /** Franchise IDs this user is scoped to. Empty array + a "global" role (see roles.ts) means all franchises. */
  franchiseIds: string[];
  mfaEnabled: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}
