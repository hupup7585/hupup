import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * New plan CR-13 (Complete Rental p9 §7, plan item 19, Dec 3, 2026): total breakdown fields.
 * Acceptance: "The order shows subtotal, fees, discounts, taxable subtotal, tax, deposit, paid and balance, adding up
 * to the cent." Read only (src/lib/total-breakdown.ts); shown in Why This Price (priceTraceOn, Off by default).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : /monroe/i.test(address) ? { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" } : { ok: false, reason: "outside" }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { taxOn } from "@/lib/pricing";
import { createOrderWithItems, markPaid } from "@/lib/orders";
import { ensurePriced } from "@/lib/order-pricing";
import { addService } from "@/lib/order-services";
import { addDiscount } from "@/lib/order-discounts";
import { totalBreakdown, type TotalBreakdown } from "@/lib/total-breakdown";
import { saveSetting } from "@/lib/settings";

let castle = 0;
let n = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Breakdown Castles", sortOrder: 1 }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Breakdown Castle", priceCents: 20000, quantity: 20, active: true }).returning())[0].id;
});
async function booking(qty = 2) {
  n++;
  const r = await createOrderWithItems({ items: [{ productId: castle, qty }], eventDate: `2027-11-${String(10 + n).padStart(2, "0")}`, channel: "POS", status: "PENDING_PAYMENT", customer: { name: "Breakdown Customer", phone: `+1845555${String(5000 + n)}`, address: "12 Forest Road, Monroe, NY 10950" } });
  if (!r.ok) throw new Error(JSON.stringify(r));
  expect(await ensurePriced(r.orderId)).toBe(true);
  return r.orderId;
}
const stored = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
function addsUp(b: TotalBreakdown) {
  expect(b.subtotalCents + b.feesCents - b.discountsCents + b.taxCents).toBe(b.totalCents);
  expect(b.differenceCents).toBe(0);
  expect(b.totalCents - b.paidCents + b.refundAddedBackCents).toBe(b.balanceCents);
  expect(b.fees.reduce((x, f) => x + f.cents, 0)).toBe(b.feesCents);
  expect(b.discounts.reduce((x, d) => x + d.cents, 0)).toBe(b.discountsCents);
}

describe("CR-13 total breakdown", () => {
  it("subtotal, fees, discounts, taxable subtotal, tax, deposit, paid and balance add up to the cent", async () => {
    const id = await booking();
    await addService(id, { name: "Setup", amount: "40.00" }, null);
    await addDiscount(id, { type: "amount", value: "25" }, null);
    await markPaid(id, 10000, "cash");
    const o = await stored(id);
    const b = (await totalBreakdown(db as never, id))!;
    expect(b.subtotalCents).toBe(40000);
    expect(b.fees).toEqual([{ label: "Delivery", cents: 1500 }, { label: "Setup", cents: 4000 }]);
    expect(b.discounts).toEqual([{ label: "Discount", cents: 2500 }]);
    expect(b.taxableSubtotalCents).toBe(40000 + 1500 + 4000 - 2500);
    expect(b.taxCents).toBe(taxOn(43000, "8.125"));
    expect(b.totalCents).toBe(o.totalCents);
    expect(b.totalCents).toBe(43000 + taxOn(43000, "8.125"));
    expect(b.paidCents).toBe(10000);
    expect(b.balanceCents).toBe(b.totalCents - 10000);
    expect(b.creditCents).toBe(0);
    expect(b.depositCents).toBeNull(); // deposits are not active (as today)
    addsUp(b);
  });

  it("an offer shows as a discount and the deposit is shown while deposits are active", async () => {
    const id = await booking(1);
    // an offer of $50 off the rentals, as recalcSubtotal stores it
    await db.update(schema.orders).set({ offerDiscountCents: 5000, offerNote: "4th Sunday free", subtotalCents: 15000, taxCents: taxOn(16500, "8.125"), totalCents: 16500 + taxOn(16500, "8.125") }).where(eq(schema.orders.id, id));
    await saveSetting("depositWords" as never, "Pay {deposit} now and {balance} by {date}." as never);
    await saveSetting("depositOn" as never, "yes" as never);
    try {
      const b = (await totalBreakdown(db as never, id))!;
      expect(b.subtotalCents).toBe(20000);
      expect(b.discounts).toEqual([{ label: "4th Sunday free", cents: 5000 }]);
      expect(b.depositCents).toBe(Math.round(b.totalCents / 2));
      addsUp(b);
    } finally {
      await saveSetting("depositOn" as never, "no" as never);
    }
  });

  it("paid more than the total: a credit owed", async () => {
    const id = await booking(1);
    const o = await stored(id);
    await markPaid(id, o.totalCents!, "cash");
    await addDiscount(id, { type: "amount", value: "10" }, null);
    const b = (await totalBreakdown(db as never, id))!;
    expect(b.balanceCents).toBeLessThan(0);
    expect(b.creditCents).toBe(-b.balanceCents);
    addsUp(b);
  });

  it("the order page shows it inside Why This Price, in Title Case", () => {
    const page = readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8");
    expect(page).toContain("data-total-breakdown");
    for (const l of ["Total Breakdown", '"Subtotal"', '"Taxable Subtotal"', '"Deposit"', '"Paid"', '"Balance"', '"Credit Owed"']) expect(page).toContain(l);
  });
});
