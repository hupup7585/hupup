import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
// @ts-expect-error plain JavaScript build script
import { checkFolder, migrationProblems } from "../scripts/check-migrations.mjs";

/* O-19 (deep check, Dec 2, 2026): a migration that drops or renames fails the live build before anything runs. */
describe("migration check", () => {
  it("every migration in drizzle/ passes today", () => {
    expect(checkFolder()).toEqual([]);
  });
  it("DROP COLUMN, DROP TABLE, RENAME, TYPE change and SET NOT NULL are refused", () => {
    for (const sql of ['ALTER TABLE "orders" DROP COLUMN "x";', 'DROP TABLE "a";', 'ALTER TABLE "a" RENAME COLUMN "b" TO "c";', 'ALTER TABLE "a" ALTER COLUMN "b" TYPE text;', 'ALTER TABLE "a" ALTER COLUMN "b" SET NOT NULL;', 'DROP INDEX "i";'])
      expect(migrationProblems("0999_x.sql", sql).length, sql).toBe(1);
  });
  it("adding, re-creating a trigger, and a marked two-step change pass; comments are not checked", () => {
    expect(migrationProblems("0999_x.sql", 'ALTER TABLE "a" ADD COLUMN IF NOT EXISTS "b" text;\nCREATE INDEX IF NOT EXISTS "i" ON "a" ("b");')).toEqual([]);
    expect(migrationProblems("0999_x.sql", 'DROP TRIGGER IF EXISTS t ON "a";\nALTER TABLE "a" DROP CONSTRAINT IF EXISTS "c";')).toEqual([]);
    expect(migrationProblems("0999_x.sql", "-- two-step: the code stopped reading b on Dec 1\nALTER TABLE \"a\" DROP COLUMN \"b\";")).toEqual([]);
    expect(migrationProblems("0999_x.sql", "-- we never rename anything here\nSELECT 1;")).toEqual([]);
  });
  it("runs first in the live build", () => {
    // WF-6 (Dec 3, 2026): the steps after the check moved into scripts/vercel-build.mjs; with MIGRATE_AFTER_BUILD unset
    // the migrator still runs first after the check, as before (tests/wf6-migrate-after-build.test.ts)
    expect(JSON.parse(readFileSync("package.json", "utf8")).scripts["vercel-build"]).toMatch(/^node scripts\/check-migrations\.mjs && node scripts\/vercel-build\.mjs$/);
  });
});
