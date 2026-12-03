import { describe, expect, it, vi } from "vitest";

/* New plan C2 (Rental spec 10.2, checklist #1, Dec 3, 2026): Calls on the Line, the caller pop-up in Admin (off). Test data only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { liveCallers } from "@/lib/caller-popup";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";

describe("Calls on the Line (caller pop-up)", () => {
  it("is off by default and shown in Admin settings", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).callerPopup).toBe(false);
    expect(configDef("callerPopup")?.type).toBe("bool");
  });
  it("lists calls on the line now with the customer matched by caller ID and their last 3 orders; ended and old calls are left out", async () => {
    const now = new Date();
    const [c] = await db.insert(schema.customers).values({ name: "Test Caller", phone: "+18455550101" }).returning();
    for (const d of ["2027-01-01", "2027-02-01", "2027-03-01", "2027-04-01"]) await db.insert(schema.orders).values({ channel: "PHONE", customerId: c.id, eventDate: d, pickupDate: d } as never);
    await db.insert(schema.callSessions).values([
      { callSid: "CA_live_known", fromNumber: "+18455550101", startedAt: new Date(now.getTime() - 60_000) },
      { callSid: "CA_live_new", fromNumber: "+18455550199", startedAt: new Date(now.getTime() - 30_000) },
      { callSid: "CA_ended", fromNumber: "+18455550101", status: "completed", startedAt: new Date(now.getTime() - 60_000) },
      { callSid: "CA_old", fromNumber: "+18455550101", startedAt: new Date(now.getTime() - 60 * 60_000) },
    ]);
    const list = await liveCallers(now);
    expect(list.map((x) => x.callSid)).toEqual(["CA_live_new", "CA_live_known"]);
    const known = list.find((x) => x.callSid === "CA_live_known")!;
    expect(known.customer?.name).toBe("Test Caller");
    expect(known.orders.map((o) => o.eventDate)).toEqual(["2027-04-01", "2027-03-01", "2027-02-01"]);
    expect(list.find((x) => x.callSid === "CA_live_new")!.customer).toBeNull();
    // audit: Admin "callerPopupMinutes" keeps a long call (one hour, on hold) listed
    const { saveSetting } = await import("@/lib/settings");
    await saveSetting("callerPopupMinutes", "90");
    expect((await liveCallers(now)).map((x) => x.callSid)).toContain("CA_old");
    await saveSetting("callerPopupMinutes", "15");
  });
});
