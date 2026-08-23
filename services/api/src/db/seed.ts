import "dotenv/config";
import { pool } from "./pool";
import { hashPassword } from "../modules/auth/passwords";

/**
 * Seeds a demo dataset: two franchises, an admin/finance/owner user for each role, one royalty
 * rule version, and a month of revenue transactions so the dashboards and settlement engine have
 * something to show immediately after `npm run db:seed`.
 */
async function main() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const { rows: existing } = await client.query("SELECT id FROM franchise LIMIT 1");
    if (existing.length > 0) {
      console.log("seed data already present, skipping");
      await client.query("ROLLBACK");
      return;
    }

    const adminId = await createUser(client, "admin@chesstronics.com", "Corporate Admin", ["CORPORATE_ADMIN"], null);
    const financeApproverId = await createUser(client, "finance.approver@chesstronics.com", "Finance Approver", ["FINANCE_APPROVER"], null);
    const financeManagerId = await createUser(client, "finance.manager@chesstronics.com", "Finance Manager", ["FINANCE_MANAGER"], null);
    const analystId = await createUser(client, "finance.analyst@chesstronics.com", "Finance Analyst", ["FINANCE_ANALYST"], null);
    const auditorId = await createUser(client, "auditor@chesstronics.com", "Read Only Auditor", ["AUDITOR"], null);

    const { rows: fr } = await client.query(
      `INSERT INTO franchise (name, territory, status) VALUES ('Atlanta North', 'Southeast', 'ACTIVE') RETURNING id`
    );
    const franchiseId = fr[0].id as string;

    const { rows: loc } = await client.query(
      `INSERT INTO franchise_location (franchise_id, name, city, state, timezone)
       VALUES ($1, 'Atlanta North - Main', 'Atlanta', 'GA', 'America/New_York') RETURNING id`,
      [franchiseId]
    );
    const locationId = loc[0].id as string;

    const ownerId = await createUser(client, "owner.atlanta@chesstronics.com", "Jordan Rivera", ["FRANCHISE_OWNER"], franchiseId);
    await createUser(client, "manager.atlanta@chesstronics.com", "Taylor Chen", ["FRANCHISE_MANAGER"], franchiseId);

    await client.query(
      `INSERT INTO franchise_owner (franchise_id, user_id, ownership_pct) VALUES ($1, $2, 100.00)`,
      [franchiseId, ownerId]
    );

    const { rows: rule } = await client.query(
      `INSERT INTO royalty_rule (franchise_id, name) VALUES ($1, 'Atlanta North Standard') RETURNING id`,
      [franchiseId]
    );
    await client.query(
      `INSERT INTO royalty_rule_version
        (royalty_rule_id, version, royalty_percentage, min_royalty, processing_fee_pct, marketing_fee_pct, effective_date, created_by)
       VALUES ($1, 1, 0.10, 100.00, 0.015, 0.01, '2026-01-01', $2)`,
      [rule[0].id, adminId]
    );

    const { rows: bank } = await client.query(
      `INSERT INTO bank_account (franchise_id, institution_name, account_mask, account_type, verification_status, status, last_validated_at)
       VALUES ($1, 'Bank of America', '4832', 'business_checking', 'VERIFIED', 'ACTIVE', now()) RETURNING id`,
      [franchiseId]
    );

    await client.query(
      `INSERT INTO stripe_connected_account (franchise_id, stripe_account_id, onboarding_status, payouts_enabled)
       VALUES ($1, 'acct_mock_atlanta_north', 'COMPLETE', true)`,
      [franchiseId]
    );

    const categories = ["CHESS_CLASSES", "ROBOTICS_CLASSES", "CHESS_TOURNAMENTS", "CAMPS", "MEMBERSHIPS", "MERCHANDISE"];
    const today = new Date();
    for (let d = 0; d < 30; d++) {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - d);
      const dateStr = date.toISOString().slice(0, 10);
      for (let i = 0; i < 3; i++) {
        const category = categories[(d + i) % categories.length];
        const gross = 200 + ((d * 7 + i * 13) % 500);
        const discount = i === 0 ? 10 : 0;
        const refund = d % 11 === 0 && i === 1 ? 25 : 0;
        const fee = Math.round(gross * 0.02 * 100) / 100;
        const net = gross - discount - refund - fee;
        await client.query(
          `INSERT INTO revenue_transaction
            (franchise_id, location_id, transaction_date, category_code, gross_amount, discount_amount,
             refund_amount, processing_fee, net_amount, payment_source, transaction_ref)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'stripe',$10)`,
          [franchiseId, locationId, dateStr, category, gross, discount, refund, fee, net, `seed-${dateStr}-${i}`]
        );
      }
    }

    await client.query("COMMIT");
    console.log("Seed complete.");
    console.log("Demo users (password: ChessDemo!2026 for all):");
    console.log("  admin@chesstronics.com (CORPORATE_ADMIN)");
    console.log("  finance.approver@chesstronics.com (FINANCE_APPROVER)");
    console.log("  finance.manager@chesstronics.com (FINANCE_MANAGER)");
    console.log("  finance.analyst@chesstronics.com (FINANCE_ANALYST)");
    console.log("  auditor@chesstronics.com (AUDITOR)");
    console.log("  owner.atlanta@chesstronics.com (FRANCHISE_OWNER)");
    console.log("  manager.atlanta@chesstronics.com (FRANCHISE_MANAGER)");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

async function createUser(
  client: import("pg").PoolClient,
  email: string,
  fullName: string,
  roles: string[],
  franchiseId: string | null
): Promise<string> {
  const passwordHash = await hashPassword("ChessDemo!2026");
  const { rows } = await client.query(
    `INSERT INTO app_user (email, full_name, status, mfa_enabled) VALUES ($1,$2,'ACTIVE', false) RETURNING id`,
    [email, fullName]
  );
  const userId = rows[0].id as string;
  await client.query(`INSERT INTO auth_credential (user_id, password_hash) VALUES ($1,$2)`, [userId, passwordHash]);
  for (const role of roles) {
    await client.query(
      `INSERT INTO user_role (user_id, role_code, franchise_id) VALUES ($1,$2,$3)`,
      [userId, role, franchiseId]
    );
  }
  return userId;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
