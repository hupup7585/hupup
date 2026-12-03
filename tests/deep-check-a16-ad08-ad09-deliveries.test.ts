import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check A-16, AD-08, AD-09 (Abraham, Dec 2, 2026, 8:40 PM ET): three Deliveries choices in All Settings, each
   defaulting to today: (A-16) may a driver mark Delivered while a balance is due (yes); (AD-08) from how many days
   before a stop it can be marked done (1 = the day before); (AD-09) which stops need the photo when photos are needed
   (both). */
const h = vi.hoisted(() => ({ staff: { userId: 0, role: "delivery" as string, name: "Moshe" } }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", () => ({ requireStaff: async () => h.staff, currentStaff: async () => h.staff }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/notify", () => ({ sendOrderText: async () => ({ texted: true, emailed: false, message: "" }), sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { addDays, todayISO } from "@/lib/dates";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { markDoneAction } from "@/app/admin/deliveries/actions";

let driver = 0;
const order = async (v: Partial<typeof schema.orders.$inferInsert>) => {
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: todayISO(), pickupDate: todayISO(), subtotalCents: 10000, totalCents: 10000, paidCents: 10000, deliveryDriverId: driver, pickupDriverId: driver, ...v }).returning();
  return o.id;
};
beforeAll(async () => {
  [{ id: driver }] = await db.insert(schema.adminUsers).values({ name: "Moshe A16", role: "delivery", phone: "+18455550801" }).returning();
  h.staff = { userId: driver, role: "delivery", name: "Moshe" };
});

describe("A-16: Delivered while a balance is due", () => {
  it("yes (default): a partly paid order is delivered as today", async () => {
    const id = await order({ status: "PENDING_PAYMENT", paidCents: 4000 });
    expect((await markDoneAction(id, "delivery")).ok).toBe(true);
  });
  it("no: the driver is told to collect it first; the Owner can still mark it", async () => {
    await saveSetting("deliveryBalanceDueOk", "no" as never);
    const id = await order({ status: "PENDING_PAYMENT", paidCents: 4000 });
    expect(await markDoneAction(id, "delivery")).toEqual({ ok: false, message: "Collect $60.00 first. This order still has a balance due, so it can be marked delivered once it is paid (or by the Owner)." });
    const paid = await order({});
    expect((await markDoneAction(paid, "delivery")).ok).toBe(true);
    h.staff = { userId: null as never, role: "owner", name: "Owner" };
    expect((await markDoneAction(id, "delivery")).ok).toBe(true);
    h.staff = { userId: driver, role: "delivery", name: "Moshe" };
    await saveSetting("deliveryBalanceDueOk", "yes" as never);
  });
});

describe("AD-08: how early a stop can be marked done", () => {
  it("1 (default): from the day before, not two days ahead", async () => {
    expect((await markDoneAction(await order({ eventDate: addDays(todayISO(), 1), pickupDate: addDays(todayISO(), 1) }), "delivery")).ok).toBe(true);
    expect((await markDoneAction(await order({ eventDate: addDays(todayISO(), 2), pickupDate: addDays(todayISO(), 2) }), "delivery")).message).toMatch(/from the day before\.$/);
  });
  it("0: that day only; 3: from three days before", async () => {
    await saveSetting("deliveryMarkDaysAhead", "0" as never);
    expect((await markDoneAction(await order({ eventDate: addDays(todayISO(), 1), pickupDate: addDays(todayISO(), 1) }), "delivery")).message).toMatch(/on that day\.$/);
    await saveSetting("deliveryMarkDaysAhead", "3" as never);
    expect((await markDoneAction(await order({ eventDate: addDays(todayISO(), 3), pickupDate: addDays(todayISO(), 3) }), "delivery")).ok).toBe(true);
    await saveSetting("deliveryMarkDaysAhead", "999" as never); // any time
    expect((await markDoneAction(await order({ eventDate: addDays(todayISO(), 60), pickupDate: addDays(todayISO(), 60) }), "delivery")).ok).toBe(true);
    await saveSetting("deliveryMarkDaysAhead", "1" as never);
  });
});

describe("AD-09: which stops need the photo", () => {
  it("both (default): the pickup needs one too; delivery: only the delivery", async () => {
    await saveSetting("deliveryPhotoRequired", true as never);
    const id = await order({ status: "DELIVERED" });
    expect((await markDoneAction(id, "pickup")).message).toMatch(/Add a photo of this pickup first/);
    await saveSetting("deliveryPhotoStops", "delivery" as never);
    expect((await markDoneAction(id, "pickup")).ok).toBe(true);
    expect((await markDoneAction(await order({}), "delivery")).message).toMatch(/Add a photo of this delivery first/);
  });
  it("(d) only the drivers listed need it; empty = everyone", async () => {
    await saveSetting("deliveryPhotoDrivers" as never, "Yossi" as never);
    expect((await markDoneAction(await order({}), "delivery")).ok).toBe(true);
    await saveSetting("deliveryPhotoDrivers" as never, "Yossi, moshe" as never);
    expect((await markDoneAction(await order({}), "delivery")).message).toMatch(/Add a photo of this delivery first/);
    await saveSetting("deliveryPhotoDrivers" as never, "" as never);
  });
});
