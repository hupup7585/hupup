import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 11:58 AM ET (round 2), B44: an order paid, fully refunded (it stays booked, e.g. the customer
   switches cards), then paid again: the order said "Second payment ... on an order already paid in full: refund it"
   and emailed the Owner to refund, while Books booked a real sale. Money given back is no longer received, so the new
   payment is a normal payment; a real second charge on an order still paid in full is still flagged. */
const h = vi.hoisted(() => ({ emails: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async (_t: string, s: string) => (h.emails.push(s), { sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { markPaid } from "@/lib/orders";
import { applyRefund } from "@/lib/refunds";

const paidOrder = async (d: string, ref: string) => {
  process.env.ADMIN_EMAIL = "owner@example.com";
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: d, pickupDate: d, subtotalCents: 10000, taxCents: 813, totalCents: 10813, deliveryAddress: "5 Main St, Monroe" }).returning();
  await markPaid(o.id, 10813, "sola", ref);
  return o.id;
};

describe("deep check 11:58 B44", () => {
  it("paid, fully refunded, paid again: a normal payment, no 'refund it' note or email", async () => {
    const id = await paidOrder("2027-05-02", "b44-1");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    await applyRefund(o, { amountCents: 10813, refundId: "b44-ref", provider: "sola", source: "admin", userId: null });
    h.emails.length = 0;
    const r = await markPaid(id, 10813, "cash", "b44-2");
    expect((r as { overpaid?: boolean }).overpaid).toBeUndefined();
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(after.notes ?? "").not.toContain("refund it");
    expect(h.emails.some((s) => /second payment/i.test(s))).toBe(false);
  });

  it("a second charge on an order still paid in full is still flagged to refund", async () => {
    const id = await paidOrder("2027-05-03", "b44-3");
    const r = await markPaid(id, 10813, "sola", "b44-4");
    expect((r as { overpaid?: boolean }).overpaid).toBe(true);
  });
});
