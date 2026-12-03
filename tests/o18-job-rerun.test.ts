import { describe, expect, it, vi } from "vitest";

/* O18 (Phase 1): Run Again on a failed job; off = today. Pausing one job already exists (System Status > Jobs). */
const h = vi.hoisted(() => ({ ran: 0, fail: false }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/orders", async (orig) => ({ ...(await orig<object>()), releaseExpired: async () => { h.ran++; if (h.fail) throw new Error("boom"); return 2; } }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, clearSettingsCache, saveSetting } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { RERUNNABLE, canRerun, rerunJob } from "@/lib/job-rerun";

const set = async (v: boolean) => (await saveSetting("jobRerunButtons" as never, v as never), clearSettingsCache());

describe("O18 run a failed job again", () => {
  it("off by default, in All Settings", () => {
    expect(SETTING_DEFAULTS.jobRerunButtons).toBe(false);
    expect(configDef("jobRerunButtons")).toMatchObject({ mode: "edit", type: "bool" });
  });
  it("only safe jobs are listed, matched by the job's base name", async () => {
    expect(await canRerun("Release ended holds (every 3 hours)")).toBe(true);
    expect(await canRerun("Backup (weekly)")).toBe(false);
    expect(Object.keys(RERUNNABLE)).not.toContain("Sola sales not on their order");
  });
  it("off: nothing runs; on: runs once, in the job history and audit log; a failure is reported", async () => {
    expect(await rerunJob("Release ended holds (every 3 hours)", null)).toBe("off");
    expect(h.ran).toBe(0);
    await set(true);
    expect(await rerunJob("Release ended holds (every 3 hours)", 7)).toBe("ran");
    expect(h.ran).toBe(1);
    expect(await rerunJob("Something else", 7)).toBe("unknown");
    h.fail = true;
    expect(await rerunJob("Release ended holds (every 3 hours)", 7)).toBe("failed");
    const runs = await db.select().from(schema.jobRuns).where(eq(schema.jobRuns.name, "Release ended holds (run again by hand)"));
    expect(runs.some((r) => r.ok === false)).toBe(true);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "job.rerun"))).length).toBe(2);
    await set(false);
  });
});
