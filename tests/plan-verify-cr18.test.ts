import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

/* Main's plan, section 7 row 1 (CR-18): "Two bookings for the last bounce house start at the same moment, one from the
   phone and one from Admin: exactly one is booked and the other gets 'not available'. This runs on every push."
   The race itself is tests/race-pos-phone.int.test.ts (real Postgres; skipped without DATABASE_URL). This file pins the
   wiring that makes it run automatically: the GitHub "Race tests" job starts a throwaway Postgres, migrates it and runs
   every *.int.test.ts. Nothing here touches a database. */
const wf = readFileSync(".github/workflows/race-tests.yml", "utf8");
const race = readFileSync("tests/race-pos-phone.int.test.ts", "utf8");

describe("CR-18: the race tests run automatically against a real Postgres", () => {
  it("the job runs on every push to the live branch (and by hand), with a throwaway Postgres service", () => {
    expect(wf).toMatch(/on:\s*\n\s*push:\s*\n\s*branches: \[claude\/nifty-mendel-7hlzdb\]/);
    expect(wf).toContain("workflow_dispatch");
    expect(wf).toMatch(/services:\s*\n\s*postgres:\s*\n\s*image: postgres:16/);
    expect(wf).toContain("DATABASE_URL: postgres://postgres:race@localhost:5432/hupup_race");
    expect(wf).not.toMatch(/secrets\./); // never the live database or any secret
  });
  it("it migrates the empty database, then runs every *.int.test.ts", () => {
    const steps = ["npm ci", "npx tsx scripts/migrate.ts", "npx tsx scripts/seed.ts", "npx vitest run tests/*.int.test.ts"];
    let at = -1;
    for (const s of steps) {
      const i = wf.indexOf(`- run: ${s}`);
      expect(i, s).toBeGreaterThan(at);
      at = i;
    }
    const ints = readdirSync("tests").filter((f) => f.endsWith(".int.test.ts"));
    expect(ints).toEqual(expect.arrayContaining(["race-pos-phone.int.test.ts", "reserve.int.test.ts", "cr11-reschedule-race.int.test.ts", "wf16-accessory-race.int.test.ts", "cr2-packages-race.int.test.ts"]));
  });
  it("the point-of-sale vs phone race: Admin New Booking and phone callers at once, exactly one wins, the rest get not available", () => {
    expect(race).toContain('channel: "POS"');
    expect(race).toContain('channel: "PHONE"');
    expect(race).toContain("Promise.all");
    expect(race).toContain("expect(results.filter((r) => r.ok)).toHaveLength(1)");
    expect(race).toContain('r.reason === "unavailable"');
    expect(race).toContain("describe.skipIf(!hasDb)");
  });
});
