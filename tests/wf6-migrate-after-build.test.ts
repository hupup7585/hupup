import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
// @ts-expect-error plain JavaScript build script
import { buildSteps, migrateAfterBuild, DATABASE_STEPS, BUILD_STEP } from "../scripts/vercel-build.mjs";

/*
 * WF-6 second half (plan item 35; open decision #22): "A broken build leaves the live database untouched." Built as an
 * environment-variable choice, MIGRATE_AFTER_BUILD: only "on" runs `next build` first; unset = today's order. Nothing
 * in the repository sets it.
 */
type Step = [string, boolean];
const cmds = (s: Step[]) => s.map(([c]) => c);
const TODAY = ["tsx scripts/migrate.ts", "tsx scripts/seed.ts", "tsx scripts/data-fixes.ts", "tsx scripts/deploy-setup.ts", "next build"];

describe("WF-6: migrations after the build check (MIGRATE_AFTER_BUILD)", () => {
  it("unset (or any other value): today's order, the same steps as the old vercel-build line", () => {
    for (const env of [{}, { MIGRATE_AFTER_BUILD: "" }, { MIGRATE_AFTER_BUILD: "off" }, { MIGRATE_AFTER_BUILD: "ON" }, { MIGRATE_AFTER_BUILD: "1" }, { MIGRATE_AFTER_BUILD: "true" }]) {
      expect(migrateAfterBuild(env), JSON.stringify(env)).toBe(false);
      expect(cmds(buildSteps(env))).toEqual(TODAY);
    }
    // data fixes and deploy set-up never stop the deploy (they were `|| true`); the rest do
    expect(DATABASE_STEPS.map(([c, opt]: Step) => `${c}:${opt}`)).toEqual(["tsx scripts/migrate.ts:false", "tsx scripts/seed.ts:false", "tsx scripts/data-fixes.ts:true", "tsx scripts/deploy-setup.ts:true"]);
    expect(BUILD_STEP).toEqual(["next build", false]);
  });

  it('"on": the build first, then the database updates (a broken build stops before migrating)', () => {
    expect(cmds(buildSteps({ MIGRATE_AFTER_BUILD: "on" }))).toEqual(["next build", ...TODAY.slice(0, 4)]);
  });

  it("the migration check still runs first, before either order", () => {
    expect(JSON.parse(readFileSync("package.json", "utf8")).scripts["vercel-build"]).toBe("node scripts/check-migrations.mjs && node scripts/vercel-build.mjs");
  });

  it("nothing in the repository sets the variable", () => {
    for (const f of ["package.json", "vercel.json", ".env.example", "next.config.ts"]) {
      let text = "";
      try {
        text = readFileSync(f, "utf8");
      } catch {
        continue;
      }
      expect(text, f).not.toMatch(/MIGRATE_AFTER_BUILD\s*[=:]/);
    }
  });

  it("the trade-off is written for the handover", () => {
    const doc = readFileSync("docs/handover/deploy-order.md", "utf8");
    expect(doc).toContain("MIGRATE_AFTER_BUILD");
    expect(doc).toMatch(/built against the old database/);
  });
});
