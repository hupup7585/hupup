import { describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, item 30: Admin "callEventsKeepDays" (0 = keep forever, today). Older call events are erased
   each night, the summary lines (booking finished, hung up, staff voicemail access) are always kept. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { callEventsKeepDays, purgeOldCallEvents } from "@/lib/call-journey";
import { SETTING_DEFAULTS } from "@/lib/settings";

const NOW = new Date("2026-12-03T12:00:00Z");
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000);

describe("deep check Dec 2 item 30: old call events", () => {
  it("default 0 keeps everything (today)", async () => {
    expect((SETTING_DEFAULTS as unknown as Record<string, unknown>).callEventsKeepDays).toBe("0");
    expect(callEventsKeepDays({})).toBe(0);
    expect(callEventsKeepDays({ callEventsKeepDays: "3" })).toBe(0); // below 7: off
    expect(callEventsKeepDays({ callEventsKeepDays: "90" })).toBe(90);
    await db.insert(schema.callEvents).values({ callSid: "CAold", kind: "step", label: "Main menu", at: ago(400) } as never);
    expect(await purgeOldCallEvents(NOW, 0)).toBe(0);
  });
  it("90 days: older steps erased, newer kept, summaries always kept", async () => {
    await db.insert(schema.callEvents).values([
      { callSid: "CAa", kind: "step", label: "old step", at: ago(100) },
      { callSid: "CAa", kind: "booking_finished", label: "old summary", at: ago(100) },
      { callSid: "CAa", kind: "vm_access", label: "old staff access", at: ago(100) },
      { callSid: "CAb", kind: "step", label: "new step", at: ago(10) },
    ] as never);
    expect(await purgeOldCallEvents(NOW, 90)).toBe(2); // the two old steps (this one and the 400-day one)
    const left = (await db.select().from(schema.callEvents)).map((e) => e.label).sort();
    expect(left).toEqual(["new step", "old staff access", "old summary"]);
  });
  it("runs in the nightly jobs", () => {
    expect(readFileSync("src/app/api/cron/frequent/route.ts", "utf8")).toContain("purgeOldCallEvents(new Date(), callEventsKeepDays(");
  });
});
