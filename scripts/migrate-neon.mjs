// Applies prisma/migrations over Neon's WebSocket driver (port 443) and records
// them in Prisma's _prisma_migrations table, so a later `prisma migrate deploy`
// sees them as already applied. Useful when outbound port 5432 is blocked.
//
// Usage: node scripts/migrate-neon.mjs
import { createHash, randomUUID } from "crypto";
import { readFileSync, readdirSync, existsSync } from "fs";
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
url.searchParams.delete("channel_binding"); // not understood by pg-connection-string used by the driver

const pool = new Pool({ connectionString: url.toString() });
const client = await pool.connect();

try {
  await client.query(`
    CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
      "id" VARCHAR(36) PRIMARY KEY NOT NULL,
      "checksum" VARCHAR(64) NOT NULL,
      "finished_at" TIMESTAMPTZ,
      "migration_name" VARCHAR(255) NOT NULL,
      "logs" TEXT,
      "rolled_back_at" TIMESTAMPTZ,
      "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
      "applied_steps_count" INTEGER NOT NULL DEFAULT 0
    )
  `);

  const migrationsDir = join(root, "prisma", "migrations");
  const dirs = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  for (const name of dirs) {
    // Normalise line endings so the checksum matches the canonical LF file
    // stored in git (Prisma hashes the migration file bytes).
    const sql = readFileSync(join(migrationsDir, name, "migration.sql"), "utf8").replace(/\r\n/g, "\n");
    const checksum = createHash("sha256").update(sql, "utf8").digest("hex");
    const existing = await client.query(
      'SELECT 1 FROM "_prisma_migrations" WHERE "migration_name" = $1 AND "finished_at" IS NOT NULL',
      [name]
    );
    if (existing.rowCount > 0) {
      console.log(`Already applied: ${name}`);
      continue;
    }
    const id = randomUUID();
    await client.query("BEGIN");
    try {
      await client.query(sql); // multi-statement script in one implicit batch
      await client.query(
        `INSERT INTO "_prisma_migrations"
          ("id", "checksum", "finished_at", "migration_name", "logs", "started_at", "applied_steps_count")
         VALUES ($1, $2, now(), $3, NULL, now(), 1)`,
        [id, checksum, name]
      );
      await client.query("COMMIT");
      console.log(`Applied: ${name}`);
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    }
  }
  console.log("Migrations are up to date.");
} finally {
  client.release();
  await pool.end();
}
