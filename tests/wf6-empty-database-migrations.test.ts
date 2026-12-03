import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createMemoryDb } from "./helpers/memory-db";

/* WF-6 (Main, Dec 3, 2026): every migration in drizzle/ applies on an empty database, in journal order, and none is
   skipped (on Dec 3 two were skipped on production because of their dates; see scripts/migration-order-guard.ts). The
   0156 repair is safe to run again on a database that already has everything. */
const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")).entries as { tag: string; when: number }[];

describe("WF-6: every migration on an empty database", () => {
  it("applies all of them, one record each, and the newest record is the newest journal date", async () => {
    const { client } = await createMemoryDb();
    const rows = (await client.query<{ n: number; last: string }>(`SELECT count(*)::int AS n, max(created_at)::text AS last FROM drizzle.__drizzle_migrations`)).rows[0];
    expect(rows.n).toBe(journal.length);
    expect(Number(rows.last)).toBe(Math.max(...journal.map((e) => e.when)));
    for (const t of ["error_log"]) expect((await client.query(`SELECT to_regclass('public.${t}') AS r`)).rows[0]).toEqual({ r: t });
  });

  it("the 0156 repair runs again without an error", async () => {
    const { client } = await createMemoryDb();
    await client.exec(readFileSync("drizzle/0156_repair_skipped_0124_0125.sql", "utf8").replace(/--> statement-breakpoint/g, ""));
  });
});
