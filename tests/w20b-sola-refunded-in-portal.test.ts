import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * W20b (Dec 1, 2026): a card sale refunded (or voided) inside Sola's own site was still recorded as paid by the payment
 * sweep and the order checks, so the order stayed paid although the money went back. Such a sale is now never recorded:
 * it is listed in System status ("Refunded or voided in Sola") and noted in the activity log. Fails before, passes after.
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendSms: async () => ({ sent: true }),
  sendMessage: async () => ({ sent: true }),
  sendOrderText: async () => ({ texted: true }),
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/orders";
import { confirmFromSola } from "@/lib/sola-confirm";
import { givenBackRefs, solaApprovedBetween, type SolaTxn } from "@/lib/sola-phonepay";
import { sweepSolaSales, unrecordedSales } from "@/lib/sola-sweep";

const ENV = { SOLA_API_KEY: "sola_test_key" };
const now = new Date("2026-12-01T17:00:00Z");
beforeAll(() => {
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
});

async function waitingOrder() {
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${Math.random()}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${Math.random()}`, priceCents: 20000, quantity: 1 }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "Test Customer", phone: "+18455550101", email: "customer@example.com" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: cu.id, eventDate: "2026-12-20", pickupDate: "2026-12-21", deliveryAddress: "12 Forest Road, Monroe, NY 10950", subtotalCents: 20000, totalCents: 20000, holdExpiresAt: new Date(now.getTime() + 3600_000) }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return o.id;
}
const sale = (id: number, ref: string, at: Date, extra: Partial<SolaTxn> = {}): SolaTxn => ({ refNum: ref, amountCents: 20000, at, invoice: `HU-${orderNumber(id)}`, last4: "1111", cardType: "Visa", approved: true, command: "cc:sale", ...extra });
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("W20b: a sale refunded inside Sola is never recorded as paid", () => {
  it("the sweep: a refund row on the same order invoice holds the sale back (listed, not recorded); the order stays unpaid", async () => {
    const id = await waitingOrder();
    const txns = [sale(id, "w20b-1", new Date(now.getTime() - 30 * 60_000)), sale(id, "w20b-1r", new Date(now.getTime() - 10 * 60_000), { command: "cc:refund" })];
    const r = await sweepSolaSales("test", { env: ENV, now, txns });
    expect(r.recorded).toEqual([]);
    const o = await order(id);
    expect([o.status, o.paidCents]).toEqual(["PENDING_PAYMENT", 0]);
    const list = await unrecordedSales(txns);
    expect(list.find((u) => u.refNum === "w20b-1")).toMatchObject({ auto: false, givenBack: true });
    const notes = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "payment.sola_found_given_back"));
    expect(notes.some((n) => (n.after as { solaRef?: string }).solaRef === "w20b-1")).toBe(true);
  });

  it("the order check (release, /paid, Admin): a sale Sola shows as refunded or voided is not recorded", async () => {
    const id = await waitingOrder();
    expect((await confirmFromSola(id, { source: "release", txns: [sale(id, "w20b-2", now, { refundedCents: 20000 })], now })).result).toBe("none");
    expect((await confirmFromSola(id, { source: "release", txns: [sale(id, "w20b-3", now), sale(id, "w20b-3v", now, { command: "cc:void", origRefNum: "w20b-3" })], now })).result).toBe("none");
    expect((await order(id)).paidCents).toBe(0);
  });

  it("an ordinary sale (nothing given back) is still recorded, and a refund sent from Admin never holds a later sale back", async () => {
    const id = await waitingOrder();
    // an Admin refund of an earlier payment of this order, saved as ours
    await db.insert(schema.orderRefunds).values({ orderId: id, amountCents: 5000, status: "succeeded", provider: "sola", stripeRefundId: "sola:w20b-ours", source: "admin" });
    const txns = [sale(id, "w20b-ours", new Date(now.getTime() - 20 * 60_000), { command: "cc:refund", amountCents: 5000 }), sale(id, "w20b-4", new Date(now.getTime() - 40 * 60_000))];
    const r = await sweepSolaSales("test", { env: ENV, now, txns });
    expect(r.recorded).toEqual([id]);
    const o = await order(id);
    expect([o.status, o.paidCents]).toEqual(["CONFIRMED", 20000]);
  });

  it("a refund of another order, or one before the sale, holds nothing back", () => {
    const a = sale(1, "a", now);
    expect([...givenBackRefs([a, sale(2, "b-r", now, { command: "cc:refund" })])]).toEqual([]);
    expect([...givenBackRefs([a, sale(1, "a-old", new Date(now.getTime() - 3600_000), { command: "cc:refund" })])]).toEqual([]);
  });

  it("Sola's report: the amount refunded on a sale and the sale a refund belongs to are read", async () => {
    const f = (async () =>
      new Response(
        JSON.stringify({
          xResult: "S",
          xReportData: [
            { xRefNum: "11", xAmount: "200.00", xEnteredDate: "2026-12-01 11:00:00", xInvoice: "HU-1001", xCommand: "cc:sale", xResponseResult: "Approved", xRefundedAmount: "200.00" },
            { xRefNum: "12", xAmount: "-200.00", xEnteredDate: "2026-12-01 11:30:00", xInvoice: "HU-1001", xCommand: "cc:refund", xResponseResult: "Approved", xRefNumOriginal: "11" },
          ],
        }),
      )) as unknown as typeof fetch;
    const txns = await solaApprovedBetween(new Date(now.getTime() - 86_400_000), now, f, ENV);
    expect(txns.map((t) => [t.refNum, t.refundedCents, t.origRefNum])).toEqual([
      ["11", 20000, null],
      ["12", 0, "11"],
    ]);
    expect([...givenBackRefs(txns)]).toEqual(["11"]);
  });
});
