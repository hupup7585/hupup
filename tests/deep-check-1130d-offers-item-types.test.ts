import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
/* Deep check Nov 30 03:00 Z18: the offers follow Catalog > Item types. A category "Water Slides" set as Jumping balloon
   gets the one-and-a-half-day price on a Chol Hamoed Friday plus Mutze Shabbes, as the phone says ("+ half for the
   next day"); before, the name rule missed it and the extra day was free. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { refreshOrderTotals } from "@/lib/orders";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-12-01T17:00:00Z"));
  process.env.HUP_CALENDAR_NOW = "2027-12-01T17:00:00Z";
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});

describe("Z18: offers and Catalog > Item types", () => {
  it("Water Slides typed as Jumping balloon: Friday plus Mutze Shabbes = 1.5 x the price", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Water Slides", sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Splash Slide", priceCents: 20000, quantity: 1 }).returning();
    await db.insert(schema.appSettings).values({ key: "itemTypes", value: { categories: { [String(c.id)]: "jumping_balloon" }, products: {} } as never });
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2028-04-14", pickupDate: "2028-04-16", subtotalCents: 0, holdExpiresAt: new Date(Date.now() + 600_000) } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
    await refreshOrderTotals(o.id);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.offerNote).toBe("Friday and Mutze Shabbos: one and a half days");
    expect(after.subtotalCents).toBe(30000);
  });
});
