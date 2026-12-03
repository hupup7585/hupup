import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* O-03 (deep check, Dec 2, 2026): the Dashboard's Scheduled Jobs card, off by default (dashboardJobHealth). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { jobHealth } from "@/lib/job-health";

describe("Scheduled Jobs card", () => {
  it("is off by default and is an All Settings switch", () => {
    expect(SETTING_DEFAULTS.dashboardJobHealth).toBe(false);
    expect(configDef("dashboardJobHealth")?.type).toBe("bool");
    expect(readFileSync("src/app/admin/(app)/page.tsx", "utf8")).toContain("scopedValue(\"dashboardJobHealth\", { channel: \"admin\" })) === true && <JobHealthCard />");
  });
  it("lists each job's last run: failed first, then not run for 6 hours, then the rest", async () => {
    const now = new Date("2026-12-03T12:00:00Z");
    const h = (n: number) => new Date(now.getTime() - n * 3600_000);
    await db.insert(schema.jobRuns).values([
      { name: "reminders", startedAt: h(1), ok: true },
      { name: "backup", startedAt: h(3), ok: false, error: "R2 down" },
      { name: "backup", startedAt: h(30), ok: true },
      { name: "address-recheck", startedAt: h(10), ok: true },
      { name: "old", startedAt: h(24 * 9), ok: false },
    ]);
    const r = await jobHealth(now);
    expect(r.map((x) => x.name)).toEqual(["backup", "address-recheck", "reminders"]);
    expect(r[0]).toMatchObject({ ok: false, error: "R2 down" });
    expect(r[1].stale).toBe(true);
    expect(r[2].stale).toBe(false);
  });
});
