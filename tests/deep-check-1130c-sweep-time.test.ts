import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Decision 14 on the Sola safety net (sola-confirm / sola-sweep / the /paid return): the sale's own time decides
 * "paid after the cut-off", never the moment our check happens to find it. Friday Dec 4, 2026, Monroe NY.
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[], texts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendSms: async (_to: string, body: string) => (h.texts.push(body), { sent: true }),
  sendMessage: async (..._a: unknown[]) => (h.texts.push(JSON.stringify(_a)), { sent: true }),
  sendOrderText: async (..._a: unknown[]) => (h.texts.push(JSON.stringify(_a)), { texted: true }),
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/orders";
import { confirmFromSola } from "@/lib/sola-confirm";
import { erevCandleLighting, bookingLock } from "@/lib/jewish-calendar";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes);

afterEach(() => vi.useRealTimers());

async function linkOrder(holdUntil: Date) {
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${Math.random()}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${Math.random()}`, priceCents: 20000, quantity: 1 }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "Yossi Friedman", phone: "+18455551234", email: "customer@example.com" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: cu.id, eventDate: "2026-12-08", pickupDate: "2026-12-09", deliveryAddress: "12 Forest Road, Monroe, NY 10950", subtotalCents: 20000, totalCents: 20000, holdExpiresAt: holdUntil }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return o.id;
}
const txn = (id: number, ref: string, at: Date) => ({ refNum: ref, amountCents: 20000, at, invoice: `HU-${orderNumber(id)}`, last4: "1111", cardType: "Visa", approved: true, command: "cc:sale" });

describe("Deep check Nov 30 (06:15 merge, decision 14): decision 14 on the safety-net path", () => {
  const candles = erevCandleLighting("2026-12-04")!;
  const cutoff = new Date(candles.getTime() - 15 * 60_000);

  it("an ORDINARY payment 3 minutes before the cut-off, found by the safety net 10 minutes after it, is not flagged", async () => {
    process.env.ADMIN_EMAIL = "owner@example.com";
    const paidAt = new Date(cutoff.getTime() - 3 * 60_000);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(paidAt.getTime() - 60_000));
    const id = await linkOrder(new Date(paidAt.getTime() + 4 * 60_000));
    const found = new Date(cutoff.getTime() + 10 * 60_000); // the webhook never came; the release's Sola check finds it
    vi.setSystemTime(found);
    const r = await confirmFromSola(id, { source: "release", txns: [txn(id, "ord-1", paidAt)], now: found });
    expect(r.result).toBe("recorded");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.paidCents).toBe(20000);
    expect(o.status).toBe("CONFIRMED"); // paid before the cut-off: an ordinary payment
  });

  it("a payment 2 minutes AFTER the cut-off, found by the hourly sweep after Shabbes, is still flagged", async () => {
    process.env.ADMIN_EMAIL = "owner@example.com";
    const paidAt = new Date(cutoff.getTime() + 2 * 60_000);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(cutoff.getTime() - 60_000));
    const id = await linkOrder(new Date(cutoff.getTime() + 4 * 60_000));
    const after = new Date(bookingLock(new Date(candles.getTime() + 60_000)).opensAt!.getTime() + 30 * 60_000); // Saturday night
    vi.setSystemTime(after);
    h.texts.length = 0;
    const r = await confirmFromSola(id, { source: "hourly job", txns: [txn(id, "late-2", paidAt)], now: after });
    expect(r.result).toBe("recorded");
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.paidCents).toBe(20000);
    expect(o.status).toBe("NEEDS_ATTENTION"); // decision 14: flagged, never silently accepted
  });
});
