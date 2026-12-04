import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Main proof 4 (Dec 3, 2026): tests that prove checklist items already live, where no test proved the exact item yet.
 *  - A261 "Alternates when an item is booked" and A262 "Two-way alternates": the nearest options the phone line offers
 *    (src/lib/alternatives.ts, live, no switch) work in both directions: the next size up of the small item is the big
 *    one, and the next size down of the big item is the small one.
 *  - A461 "Auto check-in after event": a unit is free again after its pickup day even when nobody marked the order
 *    Picked Up (the stock count is by days, src/lib/availability.ts).
 *  - A842 "Currency and number format": US dollars, written $1,234.50, and the books' base currency USD.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { getSettings, SETTING_DEFAULTS } from "@/lib/settings";
import { nearestSize, itemFreeOn } from "@/lib/services/availability";
import { checkBookable } from "@/lib/availability";
import { formatMoney, parseMoneyToCents } from "@/lib/money";

const DAY = "2027-06-15"; // a Tuesday, open
let cat = 0;
const P: Record<string, { id: number; quantity: number; categoryId: number; sizeOrder: number | null }> = {};

beforeAll(async () => {
  cat = (await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning())[0].id;
  for (const [name, size] of [["Small Castle", 1], ["Castle", 2], ["Big Castle", 3]] as const) {
    const [p] = await db.insert(schema.products).values({ categoryId: cat, name, priceCents: 10000, quantity: 1, active: true, sortOrder: size, sizeOrder: size }).returning();
    P[name] = { id: p.id, quantity: p.quantity, categoryId: cat, sizeOrder: size };
  }
  // the middle Castle is booked on DAY
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: DAY, pickupDate: "2027-06-16", subtotalCents: 10000 }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: P["Castle"].id, qty: 1, unitPriceCents: 10000 });
});

describe("A261 / A262: alternates when an item is booked, in both directions", () => {
  it("the booked Castle is not free; the next size up and the next size down are offered", async () => {
    const cal = await getSettings();
    expect(await itemFreeOn(P["Castle"], DAY, cal)).toBe(false);
    expect((await nearestSize(P["Castle"], DAY, 1, cal))?.name).toBe("Big Castle");
    expect((await nearestSize(P["Castle"], DAY, -1, cal))?.name).toBe("Small Castle");
  });
  it("two-way: the Small Castle's next size up is the Big Castle (skipping the booked one), and the Big Castle's next size down is the Small Castle", async () => {
    const cal = await getSettings();
    expect((await nearestSize(P["Small Castle"], DAY, 1, cal))?.name).toBe("Big Castle");
    expect((await nearestSize(P["Big Castle"], DAY, -1, cal))?.name).toBe("Small Castle");
  });
});

describe("A461: a unit comes back by itself after its pickup day", () => {
  it("an order still marked Delivered (never marked Picked Up) holds its unit only through the day before pickup", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "DELIVERED", channel: "POS", eventDate: "2027-07-06", pickupDate: "2027-07-07", subtotalCents: 10000 }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: P["Big Castle"].id, qty: 1, unitPriceCents: 10000 });
    expect(await checkBookable(P["Big Castle"].id, 1, "2027-07-06", db, "2027-07-07")).toBe(0);
    expect(await checkBookable(P["Big Castle"].id, 1, "2027-07-07", db, "2027-07-08")).toBe(1); // its pickup day
    expect(await checkBookable(P["Big Castle"].id, 1, "2027-07-09", db, "2027-07-10")).toBe(1);
  });
});

describe("A842: currency and number format", () => {
  it("US dollars with a comma for thousands; cents shown when there are any; the books' base currency is USD", () => {
    expect(formatMoney(123450)).toBe("$1,234.50");
    expect(formatMoney(20000)).toBe("$200");
    expect(formatMoney(20000, { cents: true })).toBe("$200.00");
    expect(parseMoneyToCents("$1,234.50")).toBe(123450);
    expect((SETTING_DEFAULTS as Record<string, unknown>).glBaseCurrency).toBe("USD");
  });
});
