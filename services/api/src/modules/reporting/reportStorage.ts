import fs from "node:fs";
import path from "node:path";
import { config } from "../../config";

/**
 * Local-filesystem stand-in for S3 + pre-signed URLs, used in dev/test. Production writes to the
 * KMS-encrypted reports S3 bucket (config.reports.s3Bucket) and issues short-lived pre-signed GET
 * URLs instead of the `/api/reports/{id}/download` passthrough this mock uses.
 */
export function storeReportFile(key: string, content: string): string {
  const dir = path.join(config.reports.localDir, path.dirname(key));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(config.reports.localDir, key), content, "utf-8");
  return key;
}

export function readReportFile(key: string): Buffer {
  return fs.readFileSync(path.join(config.reports.localDir, key));
}
