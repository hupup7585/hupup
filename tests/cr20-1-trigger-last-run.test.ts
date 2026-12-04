import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* New plan CR-20-1 (approved Dec 3, 2026): the Triggers page shows each trigger's last send and the job's last error. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { triggerJobLast, triggerLastSent } from "@/lib/own-triggers";

describe("CR-20-1 trigger last run", () => {
  it("last send time and count per trigger; the job's last run and error", async () => {
    expect(await triggerJobLast()).toBeNull();
    await db.insert(schema.auditLog).values([
      { action: "trigger.sent", entityType: "trigger", entityId: "t1:5", createdAt: new Date("2027-01-01T10:00:00Z") },
      { action: "trigger.sent", entityType: "trigger", entityId: "t1:6", createdAt: new Date("2027-01-02T10:00:00Z") },
      { action: "trigger.sent", entityType: "trigger", entityId: "t2:6", createdAt: new Date("2027-01-01T09:00:00Z") },
    ] as never);
    const m = await triggerLastSent(["t1", "t3"]);
    expect(m.get("t1")).toEqual({ at: new Date("2027-01-02T10:00:00Z"), count: 2 });
    expect(m.has("t2")).toBe(false);
    expect(m.has("t3")).toBe(false);
    await db.insert(schema.jobRuns).values({ name: "Your own triggers (every 3 hours)", ok: false, error: "Twilio down", startedAt: new Date("2027-01-03T00:00:00Z") });
    expect(await triggerJobLast()).toMatchObject({ ok: false, error: "Twilio down" });
    expect(readFileSync("src/app/admin/(app)/message-triggers/TriggersTab.tsx", "utf8")).toMatch(/data-trigger-last/);
  });
});
