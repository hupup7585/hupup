import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Pricing audit PA-22 (Dec 3, 2026): Setup's price. Count rule: "all" (today: every item by quantity), "rentalsOnly",
 * "perItemTick" (the items the customer ticks; the ticking screen is still to be built). Days rule: "firstUnpaidDay"
 * (today: one line on the first day waiting for payment), "perDay", "perOrder" (one line counting every day's items).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { applySetupChoice, orderItemCount, setupTargets } from "@/lib/setup-addon";
import { setupItemCount } from "@/lib/pa-options";
import { saveSetting } from "@/lib/settings";

let day1 = 0;
let day2 = 0;
beforeAll(async () => {
  const [b] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
  const [o] = await db.insert(schema.categories).values({ name: "Ocean Balls", sortOrder: 2, active: true }).returning();
  const castle = (await db.insert(schema.products).values({ categoryId: b.id, name: "Castle", priceCents: 10000, quantity: 9, active: true }).returning())[0].id;
  const balls = (await db.insert(schema.products).values({ categoryId: o.id, name: "500 Ocean Balls", priceCents: 1500, quantity: 9, active: true }).returning())[0].id;
  day1 = (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-07-19", pickupDate: "2027-07-20", subtotalCents: 13000 }).returning())[0].id;
  day2 = (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-07-21", pickupDate: "2027-07-22", subtotalCents: 20000 }).returning())[0].id;
  await db.insert(schema.orderItems).values([
    { orderId: day1, productId: castle, qty: 1, unitPriceCents: 10000 },
    { orderId: day1, productId: balls, qty: 2, unitPriceCents: 1500 },
    { orderId: day2, productId: castle, qty: 2, unitPriceCents: 10000 },
  ]);
  await db.insert(schema.serviceCatalog).values({ name: "Setup", priceCents: 9000, additionalPriceCents: 3500, taxable: false, active: true });
});
const setupLines = async (id: number) => (await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, id))).map((r) => r.amountCents);

describe("PA-22: Setup count rule", () => {
  it("all (today): every item by quantity; rentalsOnly leaves out the ocean balls", async () => {
    expect(await orderItemCount(day1)).toBe(3);
    await saveSetting("setupCountRule" as never, "rentalsOnly" as never);
    expect(await orderItemCount(day1)).toBe(1);
    await saveSetting("setupCountRule" as never, "all" as never);
  });
  it("perItemTick counts only the ticked items", () => {
    const lines = [{ productId: 1, qty: 1, rental: true }, { productId: 2, qty: 2, rental: false }];
    expect(setupItemCount(lines, "perItemTick", [2])).toBe(2);
    expect(setupItemCount(lines, "perItemTick")).toBe(0);
    expect(setupItemCount(lines, "all")).toBe(3);
  });
});

describe("PA-22: Setup on a booking of several days", () => {
  it("firstUnpaidDay (today): one line on the first day, its own items", async () => {
    expect(await setupTargets([day1, day2])).toEqual([{ orderId: day1, countIds: [] }]);
    expect(readFileSync("src/app/pay/[orderId]/actions.ts", "utf8")).toContain("await applySetupChoice(first.order.id, wanted);");
  });
  it("perDay: a line on every day; perOrder: one line counting every day's items", async () => {
    await saveSetting("setupDaysRule" as never, "perDay" as never);
    expect(await setupTargets([day1, day2])).toEqual([{ orderId: day1, countIds: [] }, { orderId: day2, countIds: [] }]);
    await saveSetting("setupDaysRule" as never, "perOrder" as never);
    const t = await setupTargets([day1, day2]);
    expect(t).toEqual([{ orderId: day1, countIds: [day2] }]);
    await applySetupChoice(day1, true, "pay_page", t[0].countIds);
    expect(await setupLines(day1)).toEqual([9000 + 4 * 3500]); // 5 items: $90 + 4 x $35
    await applySetupChoice(day1, false);
    await saveSetting("setupDaysRule" as never, "firstUnpaidDay" as never);
    await applySetupChoice(day1, true);
    expect(await setupLines(day1)).toEqual([9000 + 2 * 3500]); // today: 3 items on the first day
  });
});
