import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Pricing audit PA-17 (Dec 3, 2026): a customer discount on an order priced again after the discount's end date.
 * "drop" (today): it comes off. "byBookingDate": it stays when the order was made on or before the end date.
 * "keepUntilPaid": an order that already carries the discount keeps it.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { discountForOrder } from "@/lib/customer-discounts";
import { saveSetting } from "@/lib/settings";

const PHONE = "+18455550171";
let made = 0; // made before the end date, carries the discount
let plain = 0; // made before the end date, no discount saved on it
let late = 0; // made after the end date
const AFTER = "2099-02-01"; // the day it is priced again
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ phone: PHONE, name: "Test" }).returning();
  await db.insert(schema.customerDiscounts).values({ phone: PHONE, kind: "percent", percent: "10", endsOn: "2099-01-10" });
  made = (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", customerId: c.id, eventDate: "2099-01-20", pickupDate: "2099-01-21", subtotalCents: 18000, offerNote: "Customer discount: 10% off" }).returning())[0].id;
  plain = (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", customerId: c.id, eventDate: "2099-01-22", pickupDate: "2099-01-23", subtotalCents: 20000 }).returning())[0].id;
  late = (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", customerId: c.id, eventDate: "2099-01-24", pickupDate: "2099-01-25", subtotalCents: 20000, createdAt: new Date("2099-01-15T15:00:00Z") }).returning())[0].id;
});
const has = async (id: number) => Boolean(await discountForOrder(db as never, id, AFTER));

describe("PA-17: customer discount after its end date", () => {
  it("drop (today): every order loses it after the end date; before it, it counts", async () => {
    expect([await has(made), await has(plain), await has(late)]).toEqual([false, false, false]);
    expect(await discountForOrder(db as never, plain, "2099-01-05")).not.toBeNull();
  });
  it("byBookingDate: orders made on or before the end date keep it", async () => {
    await saveSetting("discountEndRule" as never, "byBookingDate" as never);
    expect([await has(made), await has(plain), await has(late)]).toEqual([true, true, false]);
  });
  it("keepUntilPaid: only an order already carrying the discount keeps it", async () => {
    await saveSetting("discountEndRule" as never, "keepUntilPaid" as never);
    expect([await has(made), await has(plain), await has(late)]).toEqual([true, false, false]);
    await saveSetting("discountEndRule" as never, "drop" as never);
    expect(await has(made)).toBe(false);
  });
});
