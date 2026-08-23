import jwt, { type SignOptions } from "jsonwebtoken";
import { config } from "../../config";
import { pool } from "../../db/pool";
import { verifyPassword } from "./passwords";
import { UnauthorizedError } from "../../lib/errors";
import { recordAudit } from "../../lib/audit";
import type { AuthenticatedUser } from "./types";
import type { Role } from "@chesstronics/shared";
import { ROLES_REQUIRING_MFA } from "@chesstronics/shared";

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;

interface CognitoLikeClaims {
  sub: string;
  email: string;
  name: string;
  "cognito:groups": string[];
  franchise_ids: string[];
  mfa_enabled: boolean;
}

/**
 * Stands in for Amazon Cognito during local development and tests. Issues JWTs with the same shape
 * (sub, email, cognito:groups) that API Gateway's Cognito JWT Authorizer would forward in production,
 * so downstream RBAC code (lib/rbac.ts) never needs to know which provider issued the token.
 * Swapping to real Cognito is a config change (AUTH_PROVIDER=cognito) that points token verification
 * at Cognito's JWKS endpoint instead of this module's signer.
 */
export async function login(
  email: string,
  password: string,
  ip: string,
  correlationId: string
): Promise<{ accessToken: string; refreshToken: string; user: AuthenticatedUser; requiresMfaStepUp: boolean }> {
  const { rows } = await pool.query(
    `SELECT u.id, u.email, u.full_name, u.status, u.mfa_enabled, u.failed_login_count, u.locked_until,
            c.password_hash
     FROM app_user u JOIN auth_credential c ON c.user_id = u.id
     WHERE u.email = $1`,
    [email]
  );

  if (rows.length === 0) {
    await recordAudit({ actor: null, action: "LOGIN_FAILED", objectType: "app_user", ip, correlationId, result: "FAILURE" });
    throw new UnauthorizedError("Invalid email or password");
  }

  const row = rows[0];
  if (row.locked_until && new Date(row.locked_until) > new Date()) {
    throw new UnauthorizedError("Account locked. Try again later.");
  }
  if (row.status !== "ACTIVE") {
    throw new UnauthorizedError("Account is not active");
  }

  const valid = await verifyPassword(password, row.password_hash);
  if (!valid) {
    const failedCount = row.failed_login_count + 1;
    const lockedUntil = failedCount >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : null;
    await pool.query(`UPDATE app_user SET failed_login_count = $1, locked_until = $2 WHERE id = $3`, [
      failedCount,
      lockedUntil,
      row.id,
    ]);
    await recordAudit({ actor: null, action: "LOGIN_FAILED", objectType: "app_user", objectId: row.id, ip, correlationId, result: "FAILURE" });
    throw new UnauthorizedError("Invalid email or password");
  }

  await pool.query(
    `UPDATE app_user SET failed_login_count = 0, locked_until = NULL, last_login_at = now() WHERE id = $1`,
    [row.id]
  );

  const { rows: roleRows } = await pool.query(
    `SELECT role_code, franchise_id FROM user_role WHERE user_id = $1`,
    [row.id]
  );
  const roles = [...new Set(roleRows.map((r) => r.role_code as Role))];
  const franchiseIds = [...new Set(roleRows.map((r) => r.franchise_id).filter(Boolean))] as string[];

  const user: AuthenticatedUser = {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    roles,
    franchiseIds,
    mfaEnabled: row.mfa_enabled,
  };

  const requiresMfa = roles.some((r) => ROLES_REQUIRING_MFA.includes(r));

  const claims: CognitoLikeClaims = {
    sub: user.id,
    email: user.email,
    name: user.fullName,
    "cognito:groups": user.roles,
    franchise_ids: user.franchiseIds,
    mfa_enabled: user.mfaEnabled,
  };

  const accessToken = jwt.sign(claims, config.jwtSecret, { expiresIn: config.jwtExpiresIn as SignOptions["expiresIn"] });
  const refreshToken = jwt.sign({ sub: user.id, type: "refresh" }, config.jwtSecret, {
    expiresIn: config.refreshExpiresIn as SignOptions["expiresIn"],
  });

  await recordAudit({ actor: user, action: "LOGIN_SUCCESS", objectType: "app_user", objectId: user.id, ip, correlationId });

  return { accessToken, refreshToken, user, requiresMfaStepUp: requiresMfa && !user.mfaEnabled };
}

export function verifyAccessToken(token: string): AuthenticatedUser {
  const claims = jwt.verify(token, config.jwtSecret) as CognitoLikeClaims & { type?: string };
  if (claims.type === "refresh") throw new UnauthorizedError("Refresh token cannot be used as access token");
  return {
    id: claims.sub,
    email: claims.email,
    fullName: claims.name,
    roles: claims["cognito:groups"] as Role[],
    franchiseIds: claims.franchise_ids ?? [],
    mfaEnabled: claims.mfa_enabled,
  };
}

export function refresh(refreshToken: string): { sub: string } {
  const claims = jwt.verify(refreshToken, config.jwtSecret) as { sub: string; type?: string };
  if (claims.type !== "refresh") throw new UnauthorizedError("Not a refresh token");
  return { sub: claims.sub };
}

export async function issueAccessTokenForUser(userId: string): Promise<{ accessToken: string; user: AuthenticatedUser }> {
  const { rows } = await pool.query(`SELECT id, email, full_name, mfa_enabled FROM app_user WHERE id = $1`, [userId]);
  if (rows.length === 0) throw new UnauthorizedError("User not found");
  const { rows: roleRows } = await pool.query(`SELECT role_code, franchise_id FROM user_role WHERE user_id = $1`, [userId]);
  const roles = [...new Set(roleRows.map((r) => r.role_code as Role))];
  const franchiseIds = [...new Set(roleRows.map((r) => r.franchise_id).filter(Boolean))] as string[];
  const user: AuthenticatedUser = {
    id: rows[0].id,
    email: rows[0].email,
    fullName: rows[0].full_name,
    roles,
    franchiseIds,
    mfaEnabled: rows[0].mfa_enabled,
  };
  const claims: CognitoLikeClaims = {
    sub: user.id,
    email: user.email,
    name: user.fullName,
    "cognito:groups": user.roles,
    franchise_ids: user.franchiseIds,
    mfa_enabled: user.mfaEnabled,
  };
  const accessToken = jwt.sign(claims, config.jwtSecret, { expiresIn: config.jwtExpiresIn as SignOptions["expiresIn"] });
  return { accessToken, user };
}
