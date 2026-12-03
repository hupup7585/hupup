import { describe, expect, it, vi } from "vitest";

/* Books deep check B-34 (Dec 3, 2026): chargebacks; a lost one books money out once (and its fee), a won one books
   nothing; Stripe's dispute notices keep it in step. B-35: Refunds and voids lists a refund, a void and a cancellation
   fee kept, once each. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import * as C from "@/lib/books-chargebacks";

const order = async (date = "2027-05-05") => (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: date, pickupDate: date, subtotalCents: 10_000, taxCents: 0, totalCents: 10_000, paidCents: 10_000, deliveryAddress: "1 Main St, Monroe, NY 10950" }).returning())[0];
const outFor = async (orderId: number) => (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, orderId))).filter((e) => e.kind === "refund" || e.kind === "processor_fee");

describe("chargebacks", () => {
  it("won books nothing; lost books the money and fee once", async () => {
    const o = await order();
    await B.recordBookingPayment(o.id, 10_000, "sola", "s1", "2027-05-05");
    const won = await C.addChargeback({ provider: "sola", orderId: o.id, amountCents: 10_000, feeCents: 2_500, disputeDate: "2027-05-20", reason: "Not received" }, null);
    await C.setChargebackStatus(won.id, "won", null);
    expect(await outFor(o.id)).toEqual([]);
    const lost = await C.addChargeback({ provider: "sola", orderId: o.id, amountCents: 10_000, feeCents: 2_500, disputeDate: "2027-05-21" }, null);
    await C.setChargebackStatus(lost.id, "lost", null);
    await C.setChargebackStatus(lost.id, "lost", null);
    const out = await outFor(o.id);
    expect(out.map((e) => [e.kind, e.category, e.amountCents])).toEqual([
      ["refund", "Chargeback", 10_000],
      ["processor_fee", "Chargeback fees", 2_500],
    ]);
    await expect(C.setChargebackStatus(lost.id, "won", null)).rejects.toThrow("booked as lost");
  });

  it("Stripe: the dispute follows Stripe's notices; lost books once, with no second fee", async () => {
    const o = await order("2027-06-06");
    await C.syncStripeDispute({ id: "dp_1", amount: 10_000, reason: "fraudulent", status: "needs_response" }, o.id);
    await C.syncStripeDispute({ id: "dp_1", amount: 10_000, reason: "fraudulent", status: "under_review" }, o.id);
    expect(await outFor(o.id)).toEqual([]);
    await C.syncStripeDispute({ id: "dp_1", amount: 10_000, reason: "fraudulent", status: "lost" }, o.id);
    await C.syncStripeDispute({ id: "dp_1", amount: 10_000, reason: "fraudulent", status: "lost" }, o.id);
    expect((await outFor(o.id)).map((e) => [e.kind, e.category, e.amountCents])).toEqual([["refund", "Chargeback", 10_000]]);
    expect((await C.listChargebacks()).filter((c) => c.stripeDisputeId === "dp_1")).toHaveLength(1);
    expect(C.stripeDisputeStatus("won")).toBe("won");
  });
});

describe("Refunds and voids", () => {
  it("a refund, a void and a cancellation fee kept appear once each", async () => {
    const R = await import("@/lib/books-reports");
    const { applyRefund } = await import("@/lib/refunds");
    const a = await order("2027-08-01");
    const b = await order("2027-08-01");
    const c = await order("2027-08-01");
    for (const o of [a, b, c]) await B.recordBookingPayment(o.id, 10_000, "sola", `p${o.id}`, "2027-08-01");
    await applyRefund(a, { amountCents: 4_000, refundId: "re_1", provider: "sola", source: "admin", userId: null });
    await applyRefund(b, { amountCents: 10_000, refundId: `sola-void:999:${b.id}`, provider: "sola", source: "admin", userId: null });
    const { bookCancellationFee } = await import("@/lib/cancel-refund");
    await bookCancellationFee(c.id, 3_000, null);
    // refunds are dated the day they are made, the payments on their own day
    const rows = await R.refundsReport(await R.entriesBetween("2020-01-01", "2099-12-31"));
    const mine = rows.filter((r) => [a.id, b.id, c.id].includes(r.orderId!));
    expect(mine.map((r) => [r.orderId, r.type, r.cents]).sort((x, y) => Number(x[0]) - Number(y[0]))).toEqual([
      [a.id, "Refund", 4_000],
      [b.id, "Void", 10_000],
      [c.id, "Kept as cancellation fee", 3_000],
    ]);
    expect(mine.find((r) => r.orderId === a.id)?.balance).toBe("Final");
  });
});
