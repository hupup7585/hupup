import { describe, expect, it, vi } from "vitest";

/* LONG LIST item 1 and Books deep check B-05 (Dec 3, 2026): Income by Item is what customers really paid (after offers,
   with the "Second day (50% off)" half), spread over the items to the cent; list price, second day and discounts beside. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";

let castle = 0;
let maze = 0;
const mk = async (lines: [number, number, number][], subtotal: number, offer = 0, note: string | null = null, paid = subtotal, refunded = 0, date = "2027-03-01") => {
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-03-04", pickupDate: "2027-03-07", subtotalCents: subtotal, offerDiscountCents: offer, offerNote: note, totalCents: subtotal, paidCents: paid, refundedCents: refunded }).returning();
  for (const [productId, qty, unit] of lines) await db.insert(schema.orderItems).values({ orderId: o.id, productId, qty, unitPriceCents: unit });
  await B.addEntry({ entryDate: date, kind: "income", category: "Bookings", amountCents: paid, method: "cash", orderId: o.id, source: "auto" }, null);
  return o.id;
};
const report = async (from: string, to: string) => {
  const R = await import("@/lib/books-reports");
  return R.incomeByItem(await R.entriesBetween(from, to));
};

describe("income by item: what was really paid", () => {
  it("Thursday to Sunday: the item's second day (50% off) counts in its income and its own column", async () => {
    const [cat] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 9, active: true }).returning();
    const [mz] = await db.insert(schema.categories).values({ name: "Inflatable Mazes", sortOrder: 10, active: true }).returning();
    castle = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle SD1", priceCents: 20_000, quantity: 5, active: true }).returning())[0].id;
    maze = (await db.insert(schema.products).values({ categoryId: mz.id, name: "Maze SD1", priceCents: 10_000, quantity: 5, active: true }).returning())[0].id;
    await mk([[castle, 1, 20_000]], 30_000, -10_000, "Thursday to Sunday: 1.5 times the rental");
    const rows = await report("2027-03-01", "2027-03-01");
    expect(rows.find((r) => r.name === "Castle SD1")).toMatchObject({ rentals: 1, listCents: 30_000, secondDayCents: 10_000, discountCents: 0, incomeCents: 30_000 });
  });
  it("two items and a $20 offer: the items add up to the rentals paid; the offer shows as discounts", async () => {
    await mk([[castle, 1, 20_000], [maze, 1, 10_000]], 28_000, 2_000, "Promo", 28_000, 0, "2027-04-01");
    const rows = await report("2027-04-01", "2027-04-01");
    const c = rows.find((r) => r.name === "Castle SD1")!;
    const z = rows.find((r) => r.name === "Maze SD1")!;
    expect(c.incomeCents + z.incomeCents).toBe(28_000);
    expect(c).toMatchObject({ listCents: 20_000, incomeCents: 18_667, discountCents: 1_333 });
    expect(z).toMatchObject({ listCents: 10_000, incomeCents: 9_333, discountCents: 667 });
  });
  it("a fully refunded booking counts nothing; a partly refunded one counts what was kept", async () => {
    await mk([[maze, 1, 10_000]], 10_000, 0, null, 10_000, 10_000, "2027-05-01");
    expect((await report("2027-05-01", "2027-05-01")).find((r) => r.name === "Maze SD1")).toBeUndefined();
    await mk([[maze, 1, 10_000]], 10_000, 0, null, 10_000, 2_500, "2027-06-01");
    expect((await report("2027-06-01", "2027-06-01")).find((r) => r.name === "Maze SD1")).toMatchObject({ incomeCents: 7_500, listCents: 7_500 });
  });
  it("an older booking whose extra is not half of each item: the whole extra is still spread over the items", async () => {
    await mk([[castle, 1, 20_000]], 27_000, -7_000, "Thursday to Sunday: 1.5 times the rental", 27_000, 0, "2027-07-01");
    expect((await report("2027-07-01", "2027-07-01")).find((r) => r.name === "Castle SD1")).toMatchObject({ incomeCents: 27_000, secondDayCents: 0, listCents: 20_000, discountCents: -7_000 });
  });
});
