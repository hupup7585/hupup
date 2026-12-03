#!/usr/bin/env node
/**
 * WF-6 second half (Website-First p2 "migrations run only after the build check"; plan item 35; open decision #22).
 * The live build's steps, in an order chosen by the environment variable MIGRATE_AFTER_BUILD:
 *
 * - unset, or anything but "on" (today's order, the default): database updates (migrate, seed, data fixes, deploy
 *   set-up), then `next build`. A build that fails at the Next.js step has already changed the database; that is why
 *   every migration must only add (scripts/check-migrations.mjs, which package.json runs before this script).
 * - "on": `next build` first; the database updates run only when the build passed, just before the deploy goes live.
 *   A broken build leaves the live database untouched. The trade-off: the new code is built against the old database,
 *   so a page that reads a new column while it is built (a static page) fails the build, and a setting the seed adds is
 *   not there yet during the build. See docs/handover/deploy-order.md.
 *
 * Nothing sets the variable; it is Abraham's choice in Vercel (Settings > Environment Variables).
 */
import { execSync } from "node:child_process";

/** [command, optional]: an optional step's failure never stops the deploy (the same as `|| true` before). */
export const DATABASE_STEPS = [
  ["tsx scripts/migrate.ts", false],
  ["tsx scripts/seed.ts", false],
  ["tsx scripts/data-fixes.ts", true],
  ["tsx scripts/deploy-setup.ts", true],
];
export const BUILD_STEP = ["next build", false];

export const migrateAfterBuild = (env = process.env) => env.MIGRATE_AFTER_BUILD === "on";

/** The steps in order for this environment. */
export function buildSteps(env = process.env) {
  return migrateAfterBuild(env) ? [BUILD_STEP, ...DATABASE_STEPS] : [...DATABASE_STEPS, BUILD_STEP];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const steps = buildSteps();
  console.log(`Build order: ${migrateAfterBuild() ? "build first, then the database updates (MIGRATE_AFTER_BUILD=on)" : "database updates, then the build (today's order)"}.`);
  for (const [cmd, optional] of steps) {
    try {
      execSync(cmd, { stdio: "inherit" });
    } catch (e) {
      if (optional) {
        console.warn(`${cmd} failed; carrying on (it never stops the deploy).`);
        continue;
      }
      process.exit(typeof e?.status === "number" && e.status > 0 ? e.status : 1);
    }
  }
}
