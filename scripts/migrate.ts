import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { dbWriteSkipReason } from "./db-guard";
import { explicitSslMode } from "../src/lib/db";

/** Applies pending migrations. Safe to run on every deploy (already-applied migrations are skipped). */
async function main() {
  const skip = dbWriteSkipReason();
  if (skip) {
    console.log(skip);
    return;
  }
  // Neon: use the direct (unpooled) connection for schema changes when available.
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) {
    console.log("No DATABASE_URL set - skipping migrations.");
    return;
  }
  const pool = new Pool({ connectionString: explicitSslMode(url), max: 1 });
  await stopIfDatedTooEarly(pool);
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  console.log("Migrations applied.");
  await reportSkipped(pool);
  await pool.end();
}
/**
 * Deep check Nov 27, 2026 (item 21): the migrator only runs a migration dated later than the last one it ran, so one
 * dated too early is skipped without a word (the Nov 9 outage). This lists any migration in the journal that the live
 * database never recorded. It only warns (0016 is known: 0023 restored its table), so a deploy is never stopped by it.
 * A new migration's "when" in drizzle/meta/_journal.json must be later than every earlier one (tests/migrations-order).
 */
async function reportSkipped(pool: Pool) {
  try {
    const { createHash } = await import("node:crypto");
    const { readFileSync } = await import("node:fs");
    const journal = JSON.parse(readFileSync("./drizzle/meta/_journal.json", "utf8")).entries as { tag: string }[];
    const done = new Set((await pool.query(`SELECT hash FROM drizzle.__drizzle_migrations`)).rows.map((r: { hash: string }) => r.hash));
    const missing = journal.filter((e) => e.tag !== "0016_call_events" && !done.has(createHash("sha256").update(readFileSync(`./drizzle/${e.tag}.sql`).toString()).digest("hex")));
    if (missing.length) {
      const tags = missing.map((e) => e.tag).join(", ");
      console.warn(`WARNING: database updates never applied (dated too early?): ${tags}`);
      // Deep check 06:00 M67: a build-log warning is read by nobody. The Owner is emailed (staff-only alert, in the
      // activity log) once for each new list of skipped updates, never on every build.
      const last = (await pool.query(`SELECT after->>'tags' AS tags FROM audit_log WHERE action = 'deploy.migrations_skipped' ORDER BY id DESC LIMIT 1`)).rows[0] as { tags?: string } | undefined;
      if (last?.tags !== tags) {
        // Deep check 11-28 N6: the list is remembered only once the Owner was told (an email that failed tries again)
        const { alertOwner } = await import("../src/lib/ops-alerts");
        const told = await alertOwner("database updates were skipped by a deploy", `These database updates are in the code but were never applied to the live database: ${tags}.\n\nThe site may be missing a table or column they add. A developer needs to apply them (they are additive) or give them a later date in drizzle/meta/_journal.json.`).catch(() => false);
        if (told) await pool.query(`INSERT INTO audit_log (action, entity_type, entity_id, after) VALUES ('deploy.migrations_skipped', 'system', '0', $1)`, [JSON.stringify({ tags })]);
      }
    }
  } catch (e) {
    console.warn("Could not check for skipped database updates:", (e as Error).message);
  }
}

/** Main, Dec 3, 2026: stop the deploy before migrating when a new migration would be skipped (scripts/migration-order-guard.ts). */
async function stopIfDatedTooEarly(pool: Pool) {
  const { createHash } = await import("node:crypto");
  const { readFileSync } = await import("node:fs");
  const { datedTooEarly } = await import("./migration-order-guard");
  const journal = JSON.parse(readFileSync("./drizzle/meta/_journal.json", "utf8")).entries as { tag: string; when: number }[];
  let rows: { hash: string; created_at: string }[] = [];
  try {
    rows = (await pool.query(`SELECT hash, created_at FROM drizzle.__drizzle_migrations`)).rows;
  } catch {
    return; // a new database: nothing applied yet, nothing can be skipped
  }
  const hashes = new Set(rows.map((r) => r.hash));
  const applied = new Set(journal.filter((e) => hashes.has(createHash("sha256").update(readFileSync(`./drizzle/${e.tag}.sql`).toString()).digest("hex"))).map((e) => e.tag));
  const last = rows.length ? Math.max(...rows.map((r) => Number(r.created_at))) : null;
  const early = datedTooEarly(journal, applied, last);
  if (early.length) {
    throw new Error(`Deploy stopped: these database updates are dated at or before the last one already applied, so they would be skipped: ${early.map((e) => e.tag).join(", ")}. Give each a later "when" in drizzle/meta/_journal.json (after ${last}) and a higher number.`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
