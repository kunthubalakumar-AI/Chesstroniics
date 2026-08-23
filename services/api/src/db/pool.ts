import { Pool } from "pg";

/**
 * Single shared connection pool. In production this connects to Aurora PostgreSQL Serverless v2
 * using credentials pulled from AWS Secrets Manager at cold start (see src/config/secrets.ts);
 * locally it reads DATABASE_URL from .env.
 */
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/chesstronics",
  ssl: process.env.PGSSL === "true" ? { rejectUnauthorized: true } : undefined,
  max: Number(process.env.DB_POOL_MAX ?? 10),
});

export async function withTransaction<T>(fn: (client: import("pg").PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
