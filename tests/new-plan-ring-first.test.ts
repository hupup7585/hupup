import { describe, expect, it, vi } from "vitest";

/* New plan F9/F10 (Rental spec checklist #2, #3, Dec 3, 2026): a known caller's staff member or event-day driver rings first (off). Test data only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { ringFirstFor } from "@/lib/ring-first";
import { ringListFor } from "@/lib/ivr/routing";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";

const S = SETTING_DEFAULTS as Record<string, unknown>;
const base = { ...S, ringTargets4: "Avi | (845) 555-9201 | 20\nLeah | (845) 555-9202 | 20" } as never;
const NOW = new Date("2027-01-12T17:00:00Z"); // Tuesday, January 12, 2027, noon New York

async function seed() {
  const [staff] = await db.insert(schema.adminUsers).values({ name: "Leah", phone: "+18455559202", role: "secretary" } as never).returning();
  const [driver] = await db.insert(schema.adminUsers).values({ name: "Driver", phone: "+18455559300", role: "driver" } as never).returning();
  const [c] = await db.insert(schema.customers).values({ name: "Test", phone: "+18455550111" }).returning();
  await db.insert(schema.orders).values({ channel: "PHONE", customerId: c.id, eventDate: "2027-01-12", pickupDate: "2027-01-13", status: "CONFIRMED", createdByStaffId: staff.id, deliveryDriverId: driver.id } as never);
}

describe("known caller rings their own staff member or driver first", () => {
  it("off by default: the line's own list, as today", async () => {
    await seed();
    expect(S.assignedStaffRoute).toBe("off");
    expect(S.eventDayDriverRoute).toBe("off");
    expect(await ringFirstFor(S, "+18455550111", "4", NOW)).toBeNull();
    expect(ringListFor(base, "4").targets.map((t) => t.label)).toEqual(["Avi", "Leah"]);
  });
  it("last staff member: the one who placed the latest order rings first (keeps their own seconds)", async () => {
    const first = await ringFirstFor({ ...S, assignedStaffRoute: "last_staff" }, "(845) 555-0111", "4", NOW);
    expect(first).toBe("+18455559202");
    expect(ringListFor(base, "4", first).targets.map((t) => t.label)).toEqual(["Leah", "Avi"]);
    expect(await ringFirstFor({ ...S, assignedStaffRoute: "last_staff" }, "+18455550999", "4", NOW)).toBeNull(); // not a saved customer
  });
  it("event day: the driver rings first on the delivery key (5) only, or every line; not on another day", async () => {
    const st = { ...S, eventDayDriverRoute: "delivery_key", assignedStaffRoute: "last_staff" };
    // main menu key 5 (delivery and pickup) rings line 6; line 5 is "issues during your rental" (audit fix)
    expect(await ringFirstFor(st, "+18455550111", "6", NOW)).toBe("+18455559300");
    expect(await ringFirstFor(st, "+18455550111", "5", NOW)).not.toBe("+18455559300");
    expect(await ringFirstFor(st, "+18455550111", "4", NOW)).toBe("+18455559202");
    expect(await ringFirstFor({ ...S, eventDayDriverRoute: "all_keys" }, "+18455550111", "4", NOW)).toBe("+18455559300");
    expect(await ringFirstFor({ ...S, eventDayDriverRoute: "all_keys" }, "+18455550111", "4", new Date("2027-01-20T17:00:00Z"))).toBeNull();
    const l = ringListFor(base, "4", "+18455559300");
    expect(l.targets.map((t) => [t.label, t.ringSeconds])).toEqual([["Assigned", 20], ["Avi", 20], ["Leah", 20]]);
  });
  it("by hand, and never a phone on Do Not Disturb or a line that rings no one", async () => {
    const st = { ...S, assignedStaffRoute: "by_hand", assignedStaffList: "(845) 555-0111 | (845) 555-9201" };
    expect(await ringFirstFor(st, "+18455550111", "4", NOW)).toBe("+18455559201");
    expect(ringListFor({ ...(base as object), staffDndPhones: "8455559201" } as never, "4", "+18455559201").targets.map((t) => t.label)).toEqual(["Leah"]);
    expect(ringListFor({ ...(base as object), ringOn4: false } as never, "4", "+18455559201").targets).toEqual([]);
    expect(validateConfig(configDef("assignedStaffList")!, "(845) 555-0111 | (845) 555-9201").ok).toBe(true);
    expect(validateConfig(configDef("assignedStaffList")!, "Leah").ok).toBe(false);
  });
});
