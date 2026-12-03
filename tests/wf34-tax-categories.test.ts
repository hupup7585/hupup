import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * New plan WF-34 (Main's plan §7 row 17; Abraham's rules Dec 3, 2026, 1:39 PM ET): tax categories on catalog items,
 * behind taxCategoriesOn (Off = today). Acceptance: a non-taxable item on a taxed order adds no tax, and the totals show
 * the taxable and non-taxable amounts. Every channel prices through quoteBooking / ensurePriced / recalcSubtotal / the
 * phone checkout, which all read the untaxed part from the same helpers.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 2500, kind: "area" }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS, saveSetting } from "@/lib/settings";
import { quoteBooking, ensurePriced } from "@/lib/order-pricing";
import { orderUntaxedCents, recalcSubtotal } from "@/lib/orders";
import { taxOn } from "@/lib/pricing";
import * as T from "@/lib/tax-categories";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
let castle = 0; // non-taxable once the switch is on
let boat = 0; // taxable (no category)
let food = 0; // the Owner's own category
const ADDR = "1 Main St, Monroe, NY 10950";
const quote = (items: { productId: number; qty: number }[]) => quoteBooking({ items, eventDate: "2027-07-19", thuSun: false, phone: null, address: ADDR });

beforeAll(async () => {
  const [b] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.categories).values({ name: "Water Fun", sortOrder: 2, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: b.id, name: "Castle", priceCents: 20000, quantity: 20, active: true, details: { [T.TAX_CATEGORY_KEY]: "Non-Taxable" } }).returning())[0].id;
  boat = (await db.insert(schema.products).values({ categoryId: p.id, name: "Water Slide", priceCents: 10000, quantity: 20, active: true }).returning())[0].id;
  food = (await db.insert(schema.products).values({ categoryId: p.id, name: "Snack Pack", priceCents: 3000, quantity: 20, active: true, details: { [T.TAX_CATEGORY_KEY]: "Food" } }).returning())[0].id;
});

describe("WF-34 tax categories (taxCategoriesOn)", () => {
  it("starts Off with a blank list (the default two categories)", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).taxCategoriesOn).toBe(false);
    expect((SETTING_DEFAULTS as Record<string, unknown>).taxCategoryList).toBe("");
    expect(T.parseTaxCategories("")).toEqual([{ name: "Taxable", taxed: true }, { name: "Non-Taxable", taxed: false }]);
  });

  it("Off (today): every item is taxed, even one with a non-taxable category", async () => {
    const q = await quote([{ productId: castle, qty: 1 }, { productId: boat, qty: 1 }]);
    expect(q.taxCents).toBe(taxOn(30000 + (q.deliveryCents ?? 0), "8.125"));
    expect(T.untaxedActive(SETTING_DEFAULTS as never)).toBe(false);
  });

  it("On: a non-taxable item on a taxed order adds no tax (live total)", async () => {
    await set("taxCategoriesOn", true);
    const both = await quote([{ productId: castle, qty: 1 }, { productId: boat, qty: 1 }]);
    const alone = await quote([{ productId: boat, qty: 1 }]);
    expect(both.deliveryCents).toBe(alone.deliveryCents);
    expect(both.taxCents).toBe(taxOn(10000 + (both.deliveryCents ?? 0), "8.125"));
    expect(both.taxCents).toBe(alone.taxCents); // the castle added $200 and no tax
    expect(both.totalCents).toBe((alone.totalCents ?? 0) + 20000);
  });

  it("On: saved orders (ensurePriced, then an items edit through recalcSubtotal) leave it out the same way", async () => {
    const [o] = await db.insert(schema.orders).values({ channel: "POS", eventDate: "2027-07-19", pickupDate: "2027-07-20", status: "PENDING_PAYMENT", deliveryAddress: ADDR }).returning();
    await db.insert(schema.orderItems).values([{ orderId: o.id, productId: castle, qty: 1, unitPriceCents: 20000 }, { orderId: o.id, productId: boat, qty: 1, unitPriceCents: 10000 }]);
    expect(await ensurePriced(o.id)).toBe(true);
    let row = (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0];
    expect(await orderUntaxedCents(db, o.id, row.subtotalCents)).toBe(20000);
    expect(row.taxCents).toBe(taxOn(10000 + row.deliveryFeeCents, "8.125"));
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: castle, qty: 1, unitPriceCents: 20000 });
    await db.transaction((tx) => recalcSubtotal(tx as never, o.id, { itemsEdited: true }));
    row = (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0];
    expect(row.subtotalCents).toBe(50000);
    expect(row.taxCents).toBe(taxOn(10000 + row.deliveryFeeCents, "8.125"));
    // the totals show the taxable and non-taxable amounts (the order page's line)
    expect(T.taxSplit({ subtotalCents: row.subtotalCents, deliveryFeeCents: row.deliveryFeeCents, untaxedCents: await orderUntaxedCents(db, o.id, row.subtotalCents), deliveryTaxed: true })).toEqual({ taxableCents: 10000 + row.deliveryFeeCents, nonTaxableCents: 40000 });
  });

  it("the Owner's own categories: extensible; an item whose category left the list is taxed again", async () => {
    await set("taxCategoryList", "Taxable: taxed\nNon-Taxable: not taxed\nFood: not taxed");
    expect((await quote([{ productId: food, qty: 2 }, { productId: boat, qty: 1 }])).taxCents).toBe(taxOn(10000 + 1500, "8.125"));
    await set("taxCategoryList", "Taxable: taxed\nNon-Taxable: not taxed");
    expect((await quote([{ productId: food, qty: 2 }, { productId: boat, qty: 1 }])).taxCents).toBe(taxOn(16000 + 1500, "8.125"));
    await set("taxCategoryList", "");
  });

  it("Off again: today's totals to the cent", async () => {
    await set("taxCategoriesOn", false);
    const q = await quote([{ productId: castle, qty: 1 }, { productId: boat, qty: 1 }]);
    expect(q.taxCents).toBe(taxOn(30000 + (q.deliveryCents ?? 0), "8.125"));
  });

  it("helpers: the list check, the split, the item's category", () => {
    expect(T.taxCategoryListProblem("Food: not taxed\nRentals: taxed")).toBeNull();
    expect(T.taxCategoryListProblem("Food free")).toMatch(/taxed or not taxed/);
    expect(T.taxSplit({ subtotalCents: 30000, deliveryFeeCents: 1500, untaxedCents: 20000, deliveryTaxed: false })).toEqual({ taxableCents: 10000, nonTaxableCents: 21500 });
    expect(T.taxSplit({ subtotalCents: 30000, deliveryFeeCents: 1500, untaxedCents: 0, deliveryTaxed: true, taxExempt: true })).toEqual({ taxableCents: 0, nonTaxableCents: 31500 });
    expect(T.withTaxCategory({ Blower: "1" }, "non-taxable", {})).toEqual({ Blower: "1", [T.TAX_CATEGORY_KEY]: "Non-Taxable" });
    expect(T.withTaxCategory({ [T.TAX_CATEGORY_KEY]: "Non-Taxable" }, "", {})).toEqual({});
    expect(T.categoryUntaxed("Non-Taxable", {})).toBe(false); // switch off
    expect(T.categoryUntaxed("non-taxable", { taxCategoriesOn: true })).toBe(true);
    expect(T.categoryUntaxed("Retired", { taxCategoriesOn: true })).toBe(false); // never guessed
  });

  it("every channel reads the same helpers (phone checkout, round once per booking, tax exempt, order page, Catalog)", () => {
    expect(readFileSync("src/lib/ivr/flow.ts", "utf8")).toMatch(/untaxedActive\(settings/);
    expect(readFileSync("src/lib/order-pricing.ts", "utf8")).toMatch(/itemTaxCategory\(byId/);
    expect(readFileSync("src/lib/tax-exempt.ts", "utf8")).toMatch(/orderUntaxedCents/);
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toMatch(/Taxable Amount .* Non-Taxable Amount/);
    expect(readFileSync("src/app/admin/(app)/catalog/page.tsx", "utf8")).toContain("Tax Category");
  });
});
