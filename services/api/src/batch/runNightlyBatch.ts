import "dotenv/config";
import { runNightlyBatch } from "./nightlyBatch";
import { pool } from "../db/pool";

/**
 * CLI/local entrypoint. In production this logic runs as a Lambda invoked by EventBridge Scheduler
 * at 23:30 in the configured business timezone (docs/architecture.md, docs/sequences.md #3); the
 * Lambda handler is a thin wrapper calling `runNightlyBatch(businessDate)` with the date computed
 * from the scheduled event, so the orchestration logic itself is identical here and in AWS.
 */
async function main() {
  const businessDate = process.argv[2] ?? new Date().toISOString().slice(0, 10);
  await runNightlyBatch(businessDate);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
