import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan WF-6-8 (Dec 3, 2026): free delivery over an amount and a minimum order on New Booking, each behind its own
 * Owner switch (Off = as today), amounts set by the Owner in dollars.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { bookingFlatDelivery } from "@/lib/delivery-flat";
import { dollarsToCents, freeDeliveryOver, minOrderProblem, rentalsCents } from "@/lib/order-thresholds";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";

let castle = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 9, active: true }).returning())[0].id;
});
const PLAIN = "2027-07-19";
const fee = async (qty: number, s: Record<string, unknown>) => (await bookingFlatDelivery([{ productId: castle, qty }], "local", s, PLAIN)).cents;

describe("WF-6-8 amounts", () => {
  it("reads dollars typed by the Owner", () => {
    expect(dollarsToCents("150")).toBe(15000);
    expect(dollarsToCents("$150.5")).toBe(15050);
    expect(dollarsToCents("")).toBeNull();
    expect(dollarsToCents("abc")).toBeNull();
    expect(dollarsToCents("-5")).toBeNull();
  });
  it("the Owner's field refuses anything but a dollar amount", () => {
    const def = configDef("freeDeliveryOverDollars")!;
    expect(validateConfig(def, "300").ok).toBe(true);
    expect(validateConfig(def, "").ok).toBe(true);
    expect(validateConfig(def, "three hundred")).toMatchObject({ ok: false, error: expect.stringMatching(/dollar amount/) });
  });
  it("rentals are catalog price times quantity", async () => {
    expect(await rentalsCents([{ productId: castle, qty: 3 }, { productId: castle, qty: 0 }])).toBe(30000);
    expect(await rentalsCents([])).toBe(0);
  });
});

describe("WF-6-8 free delivery over an amount", () => {
  it("is Off by default: delivery is charged as today", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).freeDeliveryOverOn).toBe(false);
    expect(freeDeliveryOver(SETTING_DEFAULTS as unknown as Record<string, unknown>)).toBeNull();
    expect(await fee(5, { freeDeliveryOverDollars: "100" })).toBeGreaterThan(0); // amount without the switch
  });
  it("On: free at or over the amount, charged under it; no amount = as today", async () => {
    const s = { freeDeliveryOverOn: true, freeDeliveryOverDollars: "200" };
    const today = await fee(1, {});
    expect(today).toBeGreaterThan(0);
    expect(await fee(1, s)).toBe(today);
    expect(await fee(2, s)).toBe(0);
    expect(await fee(3, s)).toBe(0);
    expect(await fee(3, { freeDeliveryOverOn: true, freeDeliveryOverDollars: "" })).toBe(await fee(3, {}));
  });
  it("audit: also free with map zone prices, judged on the booking's real rentals", async () => {
    const { bookingDeliveryCents } = await import("@/lib/order-pricing");
    const s = { deliveryPriceBase: "map", freeDeliveryOverOn: true, freeDeliveryOverDollars: "200" } as never;
    const at = (rentalsCents: number) => bookingDeliveryCents([{ productId: castle, qty: 1 }], { kind: "area", feeCents: 4000 }, s, PLAIN, { offerNote: null, phone: null, rentalsCents });
    expect(await at(25000)).toBe(0);
    expect(await at(15000)).toBe(4000);
    expect(await bookingDeliveryCents([{ productId: castle, qty: 1 }], { kind: "area", feeCents: 4000 }, { deliveryPriceBase: "map" } as never, PLAIN, { offerNote: null, phone: null, rentalsCents: 25000 })).toBe(4000);
  });
  it("every channel uses the same delivery price", () => {
    expect(readFileSync("src/lib/order-pricing.ts", "utf8")).toContain("bookingFlatDelivery(");
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).toContain("bookingFlatDelivery(");
  });
});

describe("WF-6-8 minimum order (New Booking only)", () => {
  it("Off by default: nothing is refused", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).minOrderOn).toBe(false);
    expect(minOrderProblem({ minOrderDollars: "500" }, 100)).toBeNull();
  });
  it("On: under the minimum is refused with both amounts; at or over books", () => {
    const s = { minOrderOn: true, minOrderDollars: "150" };
    expect(minOrderProblem(s, 10000)).toBe("Not booked. The rentals come to $100.00; the minimum order is $150.00.");
    expect(minOrderProblem(s, 15000)).toBeNull();
    expect(minOrderProblem({ minOrderOn: true, minOrderDollars: "" }, 100)).toBeNull();
  });
  it("New Booking checks it on the server", () => {
    const src = readFileSync("src/app/admin/(app)/pos/actions.ts", "utf8");
    expect(src).toContain("minOrderProblem(");
  });
});
