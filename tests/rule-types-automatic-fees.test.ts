import { describe, expect, it, vi } from "vitest";

/* Main plan row 24, CR-14 automatic fees: already built (deep check A-22, src/lib/fees-tax.ts, switch autoFeesOn, Off).
   Acceptance only: Off = no fee is added; On = only bookings the fee targets (every order, or its dates) get it. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { createOrderWithItems } from "@/lib/orders";
import { configDef } from "@/lib/config-registry";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
let n = 0;
async function book(day: string) {
  n++;
  const [c] = await db.insert(schema.categories).values({ name: `Fees ${n}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Fees Castle ${n}`, priceCents: 20000, quantity: 1, active: true }).returning();
  const r = await createOrderWithItems({ items: [{ productId: p.id, qty: 1 }], eventDate: day, channel: "POS", status: "PENDING_PAYMENT" });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return (await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, r.orderId))).map((s) => [s.name, s.amountCents]);
}

describe("automatic fees (exists): acceptance", () => {
  it("Off by default, Owner only (Payments)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).autoFeesOn).toBe(false);
    expect(configDef("autoFeesOn")?.group).toBe("Payments");
  });
  it("Off: none; On: only the bookings each fee targets", async () => {
    await set("addedFees", JSON.stringify([{ id: "h", name: "Holiday Fee", on: true, amountCents: 2500, when: "dates", start: "2031-12-01", end: "2031-12-31", taxed: true }]));
    expect(await book("2031-12-10")).toEqual([]);
    await set("autoFeesOn", true);
    expect(await book("2031-12-10")).toEqual([["Holiday Fee", 2500]]);
    expect(await book("2031-11-10")).toEqual([]);
    await set("autoFeesOn", false);
  });
});
