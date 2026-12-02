import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30 03:00 Z1: "Paid after Shabbes cut-off" flagged days that were paid BEFORE the cut-off. A 2-day
 * booking: day 1 paid Thursday; day 2's link paid after the cut-off: only day 2 is flagged (day 1 stays Confirmed, so
 * the Owner's Cancel never cancels it). A booking paid in full that gets a second charge after the cut-off stays
 * Confirmed (the overpaid email covers it).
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
import { processSolaNotice } from "@/lib/sola-notice";
import { orderNumber } from "@/lib/orders";
import { erevCandleLighting } from "@/lib/jewish-calendar";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes);

afterEach(() => vi.useRealTimers());
const etString = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }).replace(",", "");

async function order(status: string, paid: number, groupId: number | null, hold: Date | null, date: string) {
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${Math.random()}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${Math.random()}`, priceCents: 20000, quantity: 1 }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "Yossi Friedman", phone: "+18455551234" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: status as never, channel: "PHONE", customerId: cu.id, eventDate: date, pickupDate: date, deliveryAddress: "12 Forest Road, Monroe, NY 10950", subtotalCents: 20000, totalCents: 20000, paidCents: paid, holdExpiresAt: hold, paymentGroupId: groupId } as never).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return o.id;
}

describe("Z1: only the days this late payment went to are flagged", () => {
  const candles = erevCandleLighting("2026-12-04")!;
  const paid = new Date(candles.getTime() - 5 * 60_000); // 10 minutes after the cut-off (candles - 15)

  it("2-day booking: day 1 paid Thursday stays Confirmed; day 2 paid after the cut-off is flagged", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(paid.getTime() + 20_000));
    const d1 = await order("CONFIRMED", 20000, null, null, "2026-12-08");
    await db.update(schema.orders).set({ paymentGroupId: d1 }).where(eq(schema.orders.id, d1));
    const d2 = await order("PENDING_PAYMENT", 0, d1, new Date(paid.getTime() + 5 * 60_000), "2026-12-09");
    const r = await processSolaNotice({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(d2)}`, xRefNum: "z1-late", xAmount: "200.00", xAuthAmount: "200.00", xMaskedCardNumber: "4xxxxxxxxxxx1111", xEnteredDate: etString(paid) });
    expect(r.status).toBe(200);
    const [a] = await db.select().from(schema.orders).where(eq(schema.orders.id, d1));
    const [b] = await db.select().from(schema.orders).where(eq(schema.orders.id, d2));
    expect(b.paidCents).toBe(20000);
    expect(b.status).toBe("NEEDS_ATTENTION");
    expect(a.status).toBe("CONFIRMED");
  });

  it("a booking already paid in full, charged again after the cut-off, stays Confirmed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(paid.getTime() + 20_000));
    const id = await order("CONFIRMED", 20000, null, null, "2026-12-10");
    await processSolaNotice({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(id)}`, xRefNum: "z1-over", xAmount: "200.00", xAuthAmount: "200.00", xMaskedCardNumber: "4xxxxxxxxxxx1111", xEnteredDate: etString(paid) });
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.paidCents).toBe(40000);
    expect(o.status).toBe("CONFIRMED");
  });
});
