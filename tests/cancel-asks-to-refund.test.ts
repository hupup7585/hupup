import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Decision (Abraham, Nov 30, 2026, 10:05 PM ET, approved, via Hark): CANCEL ASKS TO REFUND. Cancelling an order with
 * card money asks "Refund $X to the card ending NNNN?" (Confirm / Cancel); X starts at the full card money and can be
 * lowered (the kept part is booked as a cancellation fee); Cancel keeps the money ("Paid $X, not refunded"); cash and
 * check are never refunded by card ("Paid $X by cash, not refunded"). Sola and Stripe, one or two payments.
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify")>()),
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
  sendSms: async () => ({ sent: false }),
}));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { confirmRefundOffer, declineRefundOffer, notRefundedLines, refundOffer, refundOfferQuestion } from "@/lib/cancel-refund";

beforeAll(() => {
  process.env.ADMIN_EMAIL = "owner@example.com";
  process.env.SOLA_API_KEY = "sola_sandbox_key";
  process.env.SOLA_REFUND_MODE = "sandbox";
  process.env.STRIPE_REFUNDS_KEY = "rk_test_cancel";
});

/** Sola and Stripe in one fake: each refund call is kept (which company, which payment, how much). */
function cards() {
  const calls: { company: "sola" | "stripe"; ref: string; cents: number }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    if (url.includes("cardknox")) {
      const b = JSON.parse(String(init.body));
      calls.push({ company: "sola", ref: b.xRefNum, cents: Math.round(Number(b.xAmount) * 100) });
      return new Response(JSON.stringify({ xResult: "A", xStatus: "Approved", xRefNum: `R${Math.random().toString(36).slice(2, 9)}` }));
    }
    if (init.method === "GET") return new Response(JSON.stringify({ data: [] }));
    const p = new URLSearchParams(String(init.body));
    calls.push({ company: "stripe", ref: p.get("charge") ?? p.get("payment_intent") ?? "", cents: Number(p.get("amount")) });
    return new Response(JSON.stringify({ id: `re_${Math.random().toString(36).slice(2, 9)}`, status: "succeeded" }));
  }) as unknown as typeof fetch;
  return { f, calls };
}

/** A cancelled order with its payments in the books: [method, cents, ref, last4] each, oldest first. */
async function cancelled(pays: [string, number, string | null, string | null][]) {
  const paid = pays.reduce((n, p) => n + p[1], 0);
  const last = pays[pays.length - 1];
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "CANCELLED", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: paid, totalCents: paid, paidCents: paid, paymentMethod: last[0], solaRefNum: last[0] === "sola" ? last[2] : null, stripePaymentId: last[0] === "stripe" ? last[2] : null, cardLast4: last[3] })
    .returning();
  for (const [method, cents, ref, last4] of pays) {
    await db.insert(schema.bookEntries).values({ entryDate: "2026-12-01", kind: "income", category: "Bookings", amountCents: cents, rentalCents: cents, method, ref, orderId: o.id, source: "auto" });
    if (ref && last4) await db.insert(schema.auditLog).values({ action: "payment.approved", entityType: "order", entityId: String(o.id), after: { orders: [o.id], result: "approved", cardLast4: last4, solaRef: ref } });
  }
  return o.id;
}
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const books = async (id: number, kind: string) => db.select().from(schema.bookEntries).where(and(eq(schema.bookEntries.orderId, id), eq(schema.bookEntries.kind, kind)));

describe("cancel asks to refund (decision, Nov 30, 2026, 10:05 PM ET)", () => {
  it("the approved question", () => {
    expect(refundOfferQuestion(20000, "1111")).toBe("Refund $200.00 to the card ending 1111?");
  });

  it("Sola, full refund: the whole card amount back, booked as a refund, no fee, nothing left 'not refunded'", async () => {
    const id = await cancelled([["sola", 20000, "S100", "1111"]]);
    const offer = (await refundOffer(id))!;
    expect(offer.cards.map((c) => [c.provider, c.ref, c.leftCents, c.defaultCents, c.last4])).toEqual([["sola", "S100", 20000, 20000, "1111"]]);
    const { f, calls } = cards();
    const r = await confirmRefundOffer(id, [{ ref: "S100", cents: 20000 }], 3, "cancel", f);
    expect(calls).toEqual([{ company: "sola", ref: "S100", cents: 20000 }]);
    expect([r.feeCents, r.failed]).toEqual([0, []]);
    expect((await order(id)).refundedCents).toBe(20000);
    expect((await books(id, "refund")).map((b) => [b.amountCents, b.category])).toEqual([[20000, "Refunds"]]);
    expect(await books(id, "cancellation_fee")).toEqual([]);
    expect(await notRefundedLines(id)).toEqual([]);
  });

  it("Stripe, part refund: the lowered amount goes back; the part kept is booked once as a cancellation fee", async () => {
    const id = await cancelled([["stripe", 20000, "ch_cancel_a", "4242"]]);
    const { f, calls } = cards();
    const r = await confirmRefundOffer(id, [{ ref: "ch_cancel_a", cents: 15000 }], 3, "cancel", f);
    expect(calls).toEqual([{ company: "stripe", ref: "ch_cancel_a", cents: 15000 }]);
    expect(r.feeCents).toBe(5000);
    expect((await order(id)).refundedCents).toBe(15000);
    expect((await books(id, "cancellation_fee")).map((b) => [b.amountCents, b.category])).toEqual([[5000, "Cancellation fee"]]);
    // the kept part moved from booking income to the fee: a "Kept as cancellation fee" line, no money sent, no tax moved
    expect((await books(id, "refund")).map((b) => [b.amountCents, b.category, b.taxCents]).sort()).toEqual([[15000, "Refunds", 0], [5000, "Kept as cancellation fee", 0]].sort());
    expect(await notRefundedLines(id)).toEqual(["Paid $50.00, not refunded"]);
    // never booked twice
    await expect(confirmRefundOffer(id, [{ ref: "ch_cancel_a", cents: 5000 }], 3, "cancel", cards().f)).resolves.toMatchObject({ feeCents: 0 });
    expect((await books(id, "cancellation_fee")).length).toBe(1);
  });

  it("Cancel (no refund): nothing sent, the order stays cancelled and shows 'Paid $X, not refunded'", async () => {
    const id = await cancelled([["sola", 20000, "S200", "1111"]]);
    expect(await declineRefundOffer(id, 3, "cancel")).toEqual(["Paid $200.00, not refunded"]);
    const o = await order(id);
    expect([o.status, o.refundedCents]).toEqual(["CANCELLED", 0]);
    expect(await books(id, "refund")).toEqual([]);
    expect(await books(id, "cancellation_fee")).toEqual([]);
    const [log] = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.cancel_refund_declined"), eq(schema.auditLog.entityId, String(id))));
    expect(log).toBeTruthy();
  });

  it("card and cash on one order: only the card is offered; the cash shows 'Paid $X by cash, not refunded'", async () => {
    const id = await cancelled([["cash", 5000, null, null], ["sola", 10000, "S300", "2222"]]);
    const offer = (await refundOffer(id))!;
    expect(offer.cards.map((c) => [c.ref, c.leftCents])).toEqual([["S300", 10000]]);
    expect(offer.notRefunded).toEqual(["Paid $50.00 by cash, not refunded"]);
    await confirmRefundOffer(id, [{ ref: "S300", cents: 10000 }], 3, "cancel", cards().f);
    expect(await notRefundedLines(id)).toEqual(["Paid $50.00 by cash, not refunded"]);
  });

  it("check only: no card question, 'Paid $X by check, not refunded'", async () => {
    const id = await cancelled([["check", 7500, null, null]]);
    const offer = (await refundOffer(id))!;
    expect(offer.cards).toEqual([]);
    expect(offer.notRefunded).toEqual(["Paid $75.00 by check, not refunded"]);
  });

  it("two card payments (Sola, then Stripe): each card its own line; each refund goes to its own payment; the fee is the rest", async () => {
    const id = await cancelled([["sola", 8000, "S400", "3333"], ["stripe", 12000, "ch_cancel_b", "4444"]]);
    const offer = (await refundOffer(id))!;
    expect(offer.cards.map((c) => [c.provider, c.ref, c.leftCents, c.last4])).toEqual([
      ["stripe", "ch_cancel_b", 12000, "4444"],
      ["sola", "S400", 8000, "3333"],
    ]);
    const { f, calls } = cards();
    // the newer card lowered (keep $20 of it), the older card in full
    const r = await confirmRefundOffer(id, [{ ref: "ch_cancel_b", cents: 10000 }, { ref: "S400", cents: 8000 }], 3, "cancel", f);
    expect(calls).toEqual([
      { company: "stripe", ref: "ch_cancel_b", cents: 10000 },
      { company: "sola", ref: "S400", cents: 8000 },
    ]);
    expect(r.feeCents).toBe(2000);
    expect((await order(id)).refundedCents).toBe(18000);
    expect(await notRefundedLines(id)).toEqual(["Paid $20.00, not refunded"]);
  });

  it("never more than a card's own money", async () => {
    const id = await cancelled([["sola", 8000, "S500", "5555"], ["stripe", 12000, "ch_cancel_c", "6666"]]);
    await expect(confirmRefundOffer(id, [{ ref: "S500", cents: 9000 }], 3, "cancel", cards().f)).rejects.toThrow("At most $80.00 can be refunded to this card.");
  });

  it("Edit Order (mode 'edit'): the amount starts at how much the total went down (latest card first), and no fee is booked", async () => {
    const id = await cancelled([["sola", 8000, "S600", "7777"], ["stripe", 12000, "ch_cancel_d", "8888"]]);
    await db.update(schema.orders).set({ status: "CONFIRMED" }).where(eq(schema.orders.id, id));
    const offer = (await refundOffer(id, { upToCents: 5000 }))!;
    expect(offer.cards.map((c) => [c.ref, c.defaultCents])).toEqual([["ch_cancel_d", 5000], ["S600", 0]]);
    const r = await confirmRefundOffer(id, [{ ref: "ch_cancel_d", cents: 5000 }], 3, "edit", cards().f);
    expect(r.feeCents).toBe(0);
    expect(await books(id, "cancellation_fee")).toEqual([]);
  });
});

describe("a refund from the cancel question is in Status History (audit, Dec 1, 2026)", () => {
  it("'Refunded $X (Card (Sola)) · Sola ref ...: order cancelled', with the staff member", async () => {
    const id = await cancelled([["sola", 9000, "S900", "9999"]]);
    await confirmRefundOffer(id, [{ ref: "S900", cents: 9000 }], 4, "cancel", cards().f);
    const rows = await db.select().from(schema.orderStatusHistory).where(eq(schema.orderStatusHistory.orderId, id));
    const line = rows.find((r) => r.reason?.startsWith("Refunded $90.00 (Card (Sola)) · Sola ref R"));
    expect(line).toMatchObject({ userId: 4 });
    expect(line!.reason).toMatch(/: order cancelled$/);
  });
});
