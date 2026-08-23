import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { pool } from "./pool";

/** Minimal forward-only migration runner: applies any .sql file in migrations/ not yet recorded. */
async function main() {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migration (
    filename text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);

  const dir = path.join(__dirname, "migrations");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

  for (const file of files) {
    const { rows } = await pool.query("SELECT 1 FROM schema_migration WHERE filename = $1", [file]);
    if (rows.length > 0) {
      console.log(`skip (already applied): ${file}`);
      continue;
    }
    const sql = fs.readFileSync(path.join(dir, file), "utf-8");
    console.log(`applying: ${file}`);
    await pool.query(sql);
    await pool.query("INSERT INTO schema_migration (filename) VALUES ($1)", [file]);
  }

  console.log("migrations complete");
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
