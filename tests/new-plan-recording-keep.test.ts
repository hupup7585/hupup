import { describe, expect, it, vi } from "vitest";

/* New plan C3 (Rental spec 10.2, Dec 3, 2026): call recordings kept for the Owner's number of days (0 = keep, today). Test data only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const removed: string[] = [];
vi.mock("@/lib/twilio-client", () => ({ getTwilio: () => ({ recordings: (sid: string) => ({ remove: async () => void removed.push(sid) }) }) }));
let keep = "0";
vi.mock("@/lib/settings", async (orig) => {
  const o = await orig<typeof import("@/lib/settings")>();
  return { ...o, getSettings: async () => ({ ...o.SETTING_DEFAULTS, callRecordingKeepDays: keep }) };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { removeOldCallRecordings } from "@/lib/call-recording";
import { SETTING_DEFAULTS } from "@/lib/settings";

describe("call recordings: days kept", () => {
  it("0 by default: nothing is removed", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).callRecordingKeepDays).toBe("0");
    const now = new Date("2027-03-01T12:00:00Z");
    await db.insert(schema.callSessions).values([
      { callSid: "CA_old_rec", status: "completed", startedAt: new Date("2027-01-01T12:00:00Z"), data: { recordingSid: "RE_old", recordingUrl: "u" } },
      { callSid: "CA_new_rec", status: "completed", startedAt: new Date("2027-02-28T12:00:00Z"), data: { recordingSid: "RE_new" } },
      { callSid: "CA_old_none", status: "completed", startedAt: new Date("2027-01-01T12:00:00Z"), data: {} },
    ]);
    expect(await removeOldCallRecordings(now)).toBe(0);
    expect(removed).toEqual([]);
  });
  it("30 days: only recordings of calls older than 30 days are removed, and the call notes it", async () => {
    keep = "30";
    const now = new Date("2027-03-01T12:00:00Z");
    expect(await removeOldCallRecordings(now)).toBe(1);
    expect(removed).toEqual(["RE_old"]);
    const [row] = await db.select().from(schema.callSessions).where(eq(schema.callSessions.callSid, "CA_old_rec"));
    expect(row.data.recordingSid).toBeUndefined();
    expect(row.data.recordingRemovedAt).toBe(now.toISOString());
    expect(await removeOldCallRecordings(now)).toBe(0); // never twice
  });
});
