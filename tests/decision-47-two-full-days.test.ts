import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Decision 47 / V40-1 (Abraham, Nov 29, 2026, 10:21 PM ET), final: "Everything should be calculated as a second full day
 * (2 full day prices)." On a booking priced as two full days (a Chanukah Friday to Sunday, decision 38, or another
 * Chanukah / Chol Hamoed closed day), EVERY item and add-on is charged two full days: ocean balls (200 balls $10 ->
 * $20), laser sets, never the 50% second-day rate. The price the phone says (addOnChargeCents, the same number the
 * spoken offers use, decision 29) equals what the cart charges. A one-and-a-half-day booking is unchanged.
 * The shared totals step (refreshOrderTotals) prices phone, website and staff bookings alike. In-memory database.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { seedPhoneCatalog } from "./helpers/phone-catalog";
import { addOnChargeCents, refreshOrderTotals } from "@/lib/orders";

const OCEAN: [string, number][] = [["200 ocean balls", 1000], ["500 ocean balls", 1500], ["700 ocean balls", 2000]];
let byName: Map<string, typeof schema.products.$inferSelect>;
const product = (name: string) => byName.get(name)!;

beforeAll(async () => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-12-01T17:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2027-12-01T17:00:00Z";
  await seedPhoneCatalog();
  for (const [name, cents] of OCEAN) await db.update(schema.products).set({ priceCents: cents }).where(eq(schema.products.name, name));
  byName = new Map((await db.select().from(schema.products)).map((p) => [p.name, p]));
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

/** A booking with these items, its totals worked out by the shared step. */
async function booking(eventDate: string, pickupDate: string, items: [string, number][]) {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate, pickupDate, subtotalCents: 0, holdExpiresAt: new Date(Date.now() + 600_000) } as never).returning();
  for (const [name, qty] of items) await db.insert(schema.orderItems).values({ orderId: o.id, productId: product(name).id, qty, unitPriceCents: product(name).priceCents });
  await refreshOrderTotals(o.id);
  return (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0];
}

describe("decision 47: two full days charge everything twice", () => {
  // Chanukah Friday Dec 24 to Sunday Dec 26, 2027 (decision 38: two full days)
  const FRI = "2027-12-24", SUN = "2027-12-26";
  it("a balloon and 200 ocean balls: both charged two full days ($10 ocean balls -> $20)", async () => {
    const balloon = [...byName.values()].find((p) => p.priceCents > 0 && /Soft Hop|Wheel|Balloon/i.test(p.name))!;
    const o = await booking(FRI, SUN, [[balloon.name, 1], ["200 ocean balls", 1]]);
    expect(o.offerNote).toBe("Closed day: 2 days");
    expect(o.subtotalCents).toBe(2 * (balloon.priceCents + 1000));
  });
  for (const [name, cents] of OCEAN)
    it(`${name}: the price the phone says for it on that booking is two full days (${(2 * cents) / 100} dollars) and the cart adds exactly that`, async () => {
      const balloon = [...byName.values()].find((p) => p.priceCents > 0 && /Soft Hop|Wheel|Balloon/i.test(p.name))!;
      const o = await booking(FRI, SUN, [[balloon.name, 1]]);
      const said = await addOnChargeCents(o.id, product(name).id);
      expect(said).toBe(2 * cents);
      await db.insert(schema.orderItems).values({ orderId: o.id, productId: product(name).id, qty: 1, unitPriceCents: cents });
      await refreshOrderTotals(o.id);
      const after = (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0];
      expect(after.subtotalCents - o.subtotalCents).toBe(said);
    });
  it("laser sets: a second set of 6 laser guns is charged two full days, never the 50% second-day rate", async () => {
    const o = await booking(FRI, SUN, [["6 Laser Guns", 1]]);
    expect(o.subtotalCents).toBe(2 * 11000);
    const said = await addOnChargeCents(o.id, product("6 Laser Guns").id);
    expect(said).toBe(2 * 11000);
  });
  it("a one-and-a-half-day booking is unchanged: 200 ocean balls on a regular Friday to Sunday add $15", async () => {
    const balloon = [...byName.values()].find((p) => p.priceCents > 0 && /Soft Hop|Wheel|Balloon/i.test(p.name))!;
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2028-01-14", pickupDate: "2028-01-16", spanDays: 1.5, subtotalCents: 0, holdExpiresAt: new Date(Date.now() + 600_000) } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: balloon.id, qty: 1, unitPriceCents: balloon.priceCents });
    await refreshOrderTotals(o.id);
    expect(await addOnChargeCents(o.id, product("200 ocean balls").id)).toBe(1500);
  });
});
