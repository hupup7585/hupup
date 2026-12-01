import { describe, expect, it, vi } from "vitest";

/*
 * Decision 14 (Nov 30, 2026, 10:47 PM ET, final), the Admin part: an order the main session flagged as paid after the
 * Shabbes / Yom Tov cut-off (NEEDS_ATTENTION, reason "paid_after_cutoff") shows the red tag "Paid after Shabbes cut-off
 * - Owner review" with its explanation; its items stay held until the Owner confirms or cancels; each step is logged
 * (who, when, Eastern); the payment is never lost.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { setOrderStatus } from "@/lib/orders";
import { checkBookable } from "@/lib/availability";
import { latestAttentionReason } from "@/lib/status-history";
import { PAID_AFTER_CUTOFF_EXPLAIN, PAID_AFTER_CUTOFF_REASON, PAID_AFTER_CUTOFF_TAG, isPaidAfterCutoff, reviewPaidAfterCutoff } from "@/lib/paid-after-cutoff";

async function flagged() {
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${Math.random()}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${Math.random()}`, priceCents: 20000, quantity: 1 }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: 20000, totalCents: 20000, paidCents: 20000 }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  await setOrderStatus(o.id, "NEEDS_ATTENTION", {}, { reason: PAID_AFTER_CUTOFF_REASON });
  return { id: o.id, productId: p.id };
}
const logs = async (id: number, action: string) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityId, String(id)), eq(schema.auditLog.action, action)));

describe("decision 14: paid after the Shabbes cut-off, the Owner's review", () => {
  it("the tag and its explanation are Abraham's words", () => {
    expect(PAID_AFTER_CUTOFF_TAG).toBe("Paid after Shabbos cut-off – Owner review"); // the approved text: an en dash (U+2013)
    expect(PAID_AFTER_CUTOFF_EXPLAIN).toBe("This customer paid after our Shabbos or Yom Tov closing time. Please review before confirming.");
    expect(isPaidAfterCutoff("paid_after_cutoff")).toBe(true);
    expect(isPaidAfterCutoff("Paid after the hold ended; the items were taken")).toBe(false);
  });

  it("flagged: the items stay held; Confirm makes it a booking, logged", async () => {
    const { id, productId } = await flagged();
    expect(await latestAttentionReason(id)).toBe("paid_after_cutoff");
    expect(await checkBookable(productId, 1, "2026-12-20", db)).toBe(0); // still held for this customer
    expect((await reviewPaidAfterCutoff(id, "confirm", null)).ok).toBe(true);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.status).toBe("CONFIRMED");
    expect(o.paidCents).toBe(20000); // never lost
    expect((await logs(id, "order.paid_after_cutoff_confirmed"))[0].after).toMatchObject({ paidCents: 20000 });
    expect(((await logs(id, "order.paid_after_cutoff_confirmed"))[0].after as { at: string }).at).toMatch(/ ET$/);
    expect((await reviewPaidAfterCutoff(id, "cancel", null)).ok).toBe(false); // reviewed once
  });

  it("Cancel frees the items, keeps the payment recorded (refund in Sola), logged", async () => {
    const { id, productId } = await flagged();
    const r = await reviewPaidAfterCutoff(id, "cancel", null);
    expect(r).toMatchObject({ ok: true });
    expect(r.message).toContain("refund it in Sola");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.status).toBe("CANCELLED");
    expect(o.paidCents).toBe(20000);
    expect(await checkBookable(productId, 1, "2026-12-20", db)).toBe(1);
    expect(await logs(id, "order.paid_after_cutoff_cancelled")).toHaveLength(1);
  });

  it("another Needs attention order is not reviewed here", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2026-12-20", pickupDate: "2026-12-21" }).returning();
    await setOrderStatus(o.id, "NEEDS_ATTENTION", {}, { reason: "Paid less than the total" });
    expect((await reviewPaidAfterCutoff(o.id, "confirm", null)).ok).toBe(false);
  });
});
