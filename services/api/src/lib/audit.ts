import type { PoolClient } from "pg";
import { pool } from "../db/pool";
import type { AuthenticatedUser } from "../modules/auth/types";

export interface AuditInput {
  actor: AuthenticatedUser | null;
  action: string;
  objectType: string;
  objectId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  ip?: string | null;
  correlationId?: string | null;
  result?: "SUCCESS" | "FAILURE";
}

/**
 * Writes an append-only audit_event row. The `chesstronics_app` DB role has no UPDATE/DELETE grant
 * on audit_event (see 0001_init.sql), so this function is the only way audit history is created and
 * it is intentionally the only write path in the codebase that touches this table.
 */
export async function recordAudit(input: AuditInput, client?: PoolClient): Promise<void> {
  const db = client ?? pool;
  await db.query(
    `INSERT INTO audit_event
      (user_id, user_email, role, action, object_type, object_id, old_value, new_value, ip, correlation_id, result)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      input.actor?.id ?? null,
      input.actor?.email ?? "system",
      input.actor?.roles?.join(",") ?? "system",
      input.action,
      input.objectType,
      input.objectId ?? null,
      input.oldValue ? JSON.stringify(input.oldValue) : null,
      input.newValue ? JSON.stringify(input.newValue) : null,
      input.ip ?? null,
      input.correlationId ?? null,
      input.result ?? "SUCCESS",
    ]
  );
}
