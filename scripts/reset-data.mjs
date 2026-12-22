// Clears all transactional/test data (enquiries, assignments, notifications,
// payments, webhook events) and restores providers, subscriptions and rotation
// cursors to the initial seeded state. Services/providers themselves are kept.
//
// Usage: npm run db:reset-data
import { readFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { Pool, neonConfig } from "@neondatabase/serverless";

neonConfig.webSocketConstructor = WebSocket; // Node.js 22+ global
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envPath = join(root, ".env");
  if (!existsSync(envPath)) throw new Error(".env not found and DATABASE_URL is not set");
  const match = readFileSync(envPath, "utf8").match(/^DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m);
  if (!match) throw new Error("DATABASE_URL missing from .env");
  return match[1];
}

const url = new URL(loadDatabaseUrl());
url.searchParams.delete("channel_binding");

const pool = new Pool({ connectionString: url.toString() });
const client = await pool.connect();
try {
  await client.query("BEGIN");
  await client.query(
    'TRUNCATE TABLE "Notification", "LeadAssignment", "Enquiry", "PaymentEvent", "Payment" RESTART IDENTITY CASCADE'
  );
  await client.query(`UPDATE "Subscription" SET status = 'INACTIVE', "activatedAt" = NULL`);
  await client.query(`UPDATE "Provider" SET "quotaResetAt" = now(), active = true, "monthlyQuota" = 10`);
  await client.query(`UPDATE "AllocationRule" SET cursor = 0`);
  await client.query("COMMIT");
  console.log("Test data cleared. Providers, quotas and rotation cursors reset to initial state.");
} catch (e) {
  await client.query("ROLLBACK");
  throw e;
} finally {
  client.release();
  await pool.end();
}
