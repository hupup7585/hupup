import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* New plan WF-15 test 9 (Website-First p.10, Dec 3, 2026): "prices and tax are calculated server-side and snapshots
   remain unchanged on old orders." Setup copied from edit-order.test.ts.
   Edit order (Abraham, Nov 30, 2026, 10:05 PM ET): an "Edit Order" button on every order opens New booking's first page
   filled in with the order; saving changes THIS order (same number), checks the stock without the order's own units,
   reprices it, and only asks for the difference: added items are charged (with their tax / delivery change) never the
   whole total again; a lower total is never refunded by itself (the refund question is shown). Every edit is in the
   order's history and the audit log. */
const who = vi.hoisted(() => ({ role: "owner" as string }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: who.role, name: who.role === "owner" ? "Owner" : "Secretary" }), requireStaff: async () => ({ userId: null, role: who.role, name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: false }) }));
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : /monroe/i.test(address) ? { ok: true, zone: "Monroe", feeCents: 1500, kind: "area" } : { ok: false, reason: "outside" }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createOrderWithItems, markPaid, orderNumber } from "@/lib/orders";
import { ensurePriced } from "@/lib/order-pricing";
import { canEditOrder, editPrefill } from "@/lib/edit-order";
import { balanceDueCents } from "@/lib/balance-due";
import { recordPaymentAction, sendPayLinkAction } from "@/app/admin/(app)/orders/actions";
import { saveSetting } from "@/lib/settings";
import { getPaymentGroup, refreshOrderTotals } from "@/lib/orders";
import { docFromBooking, docDetail } from "@/lib/invoices";
import { editOrderAction } from "@/app/admin/(app)/pos/edit-actions";

const ADDRESS = "12 Forest Road, Monroe, NY 10950";
const DAY = "2027-06-15"; // a Tuesday, open
const OTHER_DAY = "2027-06-22"; // the next Tuesday
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
let castle = 0;
let slide = 0;
let n = 0;

beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret-that-is-long-enough-123"; // the signed payment link
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Edit Test Castles", sortOrder: 1 }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Edit Castle", priceCents: 20000, quantity: 1, active: true }).returning())[0].id;
  slide = (await db.insert(schema.products).values({ categoryId: c.id, name: "Edit Slide", priceCents: 10000, quantity: 3, active: true }).returning())[0].id;
});

/** A test booking: one castle on DAY, priced, paid in full by card (Sola). */
async function paidBooking(items: { productId: number; qty: number }[] = [{ productId: castle, qty: 1 }], day = DAY) {
  n++;
  const r = await createOrderWithItems({ items, eventDate: day, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 3600_000), customer: { name: "Edit Test", phone: `+1845555${String(6000 + n)}`, address: ADDRESS } });
  if (!r.ok) throw new Error(`setup: ${JSON.stringify(r)}`);
  expect(await ensurePriced(r.orderId)).toBe(true);
  const o = await get(r.orderId);
  await markPaid(o.id, o.totalCents!, "sola", `ED${n}0001`);
  expect((await get(o.id)).status).toBe("CONFIRMED");
  return o.id;
}
const input = async (id: number, change: Partial<Parameters<typeof editOrderAction>[1]> = {}) => {
  const p = (await editPrefill(id))!;
  return { date: p.date, items: p.items, ...p.form, thuSun: p.thuSun, ...change };
};


describe("an old order keeps its prices (WF-15 test 9)", () => {
  it("a catalog price change, a new sales tax rate and a re-check of the order leave a paid order exactly as it was", async () => {
    const id = await paidBooking();
    const unpaid = (await createOrderWithItems({ items: [{ productId: slide, qty: 1 }], eventDate: OTHER_DAY, channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 3600_000), customer: { name: "Snap Test", phone: "+18455559871", address: ADDRESS } }));
    if (!unpaid.ok) throw new Error("setup");
    expect(await ensurePriced(unpaid.orderId)).toBe(true);
    const snap = async (oid: number) => {
      const o = await get(oid);
      const lines = await db.select({ p: schema.orderItems.productId, u: schema.orderItems.unitPriceCents, q: schema.orderItems.qty }).from(schema.orderItems).where(eq(schema.orderItems.orderId, oid));
      return { sub: o.subtotalCents, fee: o.deliveryFeeCents, tax: o.taxCents, pct: o.taxPercent, total: o.totalCents, lines };
    };
    const before = await snap(id);
    const beforeUnpaid = await snap(unpaid.orderId);
    const dueBefore = (await getPaymentGroup(unpaid.orderId))!.due;
    // the Owner changes prices and the tax rate afterwards
    await db.update(schema.products).set({ priceCents: 99900 }).where(eq(schema.products.id, castle));
    await db.update(schema.products).set({ priceCents: 55500 }).where(eq(schema.products.id, slide));
    await saveSetting("salesTaxPercent", "9.5" as never);
    try {
      // the order is looked at again the ways the system does (pricing check, totals refresh, the pay page, an invoice)
      await ensurePriced(id);
      await ensurePriced(unpaid.orderId);
      expect(await snap(id)).toEqual(before);
      expect(await snap(unpaid.orderId)).toEqual(beforeUnpaid);
      expect((await getPaymentGroup(unpaid.orderId))!.due).toBe(dueBefore);
      const doc = await docFromBooking(id, "invoice", null);
      const d = (await docDetail(doc.id))!;
      expect(d.doc.amountCents).toBe(before.total);
      expect(d.lines.find((l) => l.description.includes("Edit Castle"))?.unitCents).toBe(20000);
      void refreshOrderTotals; // (refreshOrderTotals re-prices only an order that is being priced; covered by ensurePriced above)
    } finally {
      await saveSetting("salesTaxPercent", "8.125" as never);
      await db.update(schema.products).set({ priceCents: 20000 }).where(eq(schema.products.id, castle));
      await db.update(schema.products).set({ priceCents: 10000 }).where(eq(schema.products.id, slide));
    }
  });
});
