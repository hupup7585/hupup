import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Pricing audit PA-23 (Dec 3, 2026): added fees. (b) a switch, off to start: staff add each fee to an order only once.
 * (c) a choice, "waiting" to start: "off" keeps Every Order and Between Two Dates fees off for good (never charged by
 * themselves) and lists them for staff to add by hand.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", () => ({ requireAdmin: async () => ({ userId: null, role: "OWNER" }), requireOwner: async () => ({ userId: null, role: "OWNER" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { FEE_PENDING, feeStatus, staffFees, parseFees } from "@/lib/fees-tax";
import { addFeeServiceAction } from "@/app/admin/(app)/orders/[id]/services-actions";

const FEES = JSON.stringify([
  { id: "trip", name: "Long Trip Fee", on: true, amountCents: 2500, when: "manual", taxed: false },
  { id: "every", name: "Cleaning Fee", on: true, amountCents: 1000, when: "every_order", taxed: false },
]);
let orderId = 0;
beforeAll(async () => {
  orderId = (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-07-19", pickupDate: "2027-07-20", subtotalCents: 10000 }).returning())[0].id;
  await saveSetting("addedFees" as never, FEES as never);
});
const lines = async () => (await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, orderId))).map((r) => r.name);

describe("PA-23: added fees", () => {
  it("waiting (today): automatic fees wait to be connected and are not on the staff list", () => {
    const list = parseFees(FEES);
    expect(feeStatus(list[1])).toEqual({ connected: false, label: "Waiting: Automatic Added Fees Is Off" });
    expect(staffFees(list).map((f) => f.id)).toEqual(["trip"]);
  });
  it("off: automatic fees stay off and staff can add them by hand", () => {
    const list = parseFees(FEES);
    expect(feeStatus(list[1], "off")).toEqual({ connected: true, label: "Automatic Off: Staff Add It on the Order" });
    expect(staffFees(list, "off").map((f) => f.id)).toEqual(["trip", "every"]);
  });
  it("today a fee can be added twice; with the switch on, only once", async () => {
    expect((await addFeeServiceAction(orderId, "trip")).ok).toBe(true);
    expect((await addFeeServiceAction(orderId, "trip")).ok).toBe(true);
    expect(await lines()).toEqual(["Long Trip Fee", "Long Trip Fee"]);
    expect((await addFeeServiceAction(orderId, "every")).ok).toBe(false); // waiting: not for staff
    await saveSetting("feeAddOncePerOrder" as never, true as never);
    await saveSetting("addedFeesAutomatic" as never, "off" as never);
    const again = await addFeeServiceAction(orderId, "trip");
    expect(again).toEqual({ ok: false, message: "Long Trip Fee is already on this order." });
    expect((await addFeeServiceAction(orderId, "every")).ok).toBe(true);
    expect((await addFeeServiceAction(orderId, "every")).ok).toBe(false);
    expect(await lines()).toEqual(["Long Trip Fee", "Long Trip Fee", "Cleaning Fee"]);
  });
});
