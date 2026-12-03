import { describe, expect, it, vi } from "vitest";

/* New plan CR-3.2-4 + CR-19-5 (approved Dec 3, 2026): timed jobs run one at a time and are Stopped after repeated
   failures until run again by hand (jobGuardOn, Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ ok: true }) }));
vi.mock("@/lib/owner-alert-routes", () => ({ ownerAlertEmail: async () => null }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { runJob } from "@/lib/jobs";
import { isStopped, markRestarted, releaseLease, stoppedJobs, takeLease } from "@/lib/job-guard";

const boom = async () => {
  throw new Error("down");
};

describe("CR-3.2-4 job guard", () => {
  it("Off by default: a failing job keeps being tried", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).jobGuardOn).toBe(false);
    let n = 0;
    for (let i = 0; i < 4; i++) await runJob("Guard test A", async () => { n++; throw new Error("x"); }, { tries: 1, waitMs: 0 });
    expect(n).toBe(4);
  });
  it("one at a time: a running job is not started again", async () => {
    await saveSetting("jobGuardOn" as never, true as never, null);
    expect(await takeLease("Guard test B")).toBe(true);
    let ran = false;
    expect(await runJob("Guard test B", async () => { ran = true; return 1; }, { tries: 1, waitMs: 0 })).toBeNull();
    expect(ran).toBe(false);
    await releaseLease("Guard test B");
    expect(await runJob("Guard test B", async () => 7, { tries: 1, waitMs: 0 })).toBe(7);
    // the lease is given back after the run (and after a failure)
    expect(await takeLease("Guard test B")).toBe(true);
    await releaseLease("Guard test B");
  });
  it("Stopped after 3 failed runs; skipped; a run by hand that works starts it again", async () => {
    const st = { jobGuardOn: true };
    for (let i = 0; i < 3; i++) await runJob("Guard test C", boom, { tries: 1, waitMs: 0 });
    expect(await isStopped("Guard test C", st)).toBe(true);
    expect(await stoppedJobs(st)).toContain("Guard test C");
    let ran = false;
    await runJob("Guard test C", async () => { ran = true; return 1; }, { tries: 1, waitMs: 0 });
    expect(ran).toBe(false);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "job.stopped"))).length).toBe(1);
    // by hand still runs
    await runJob("Guard test C (run again by hand)", async () => { ran = true; return 1; }, { tries: 1, waitMs: 0 });
    expect(ran).toBe(true);
    await markRestarted("Guard test C", null);
    expect(await isStopped("Guard test C", st)).toBe(false);
    expect(await stoppedJobs(st)).not.toContain("Guard test C");
  });
});
