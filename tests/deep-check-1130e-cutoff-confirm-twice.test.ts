import { afterEach, describe, expect, it, vi, beforeAll } from "vitest";

/*
 * Deep check Nov 30 06:00 A5: the Owner's Confirm on a "Paid after Shabbes cut-off" booking pressed twice at the same
 * moment sent the customer the payment-received text and email twice. Once now.
 */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; text: string }[], texts: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({
  sendSms: async (_to: string, body: string) => (h.texts.push(body), { sent: true }),
  sendMessage: async () => ({ sent: true }),
  sendOrderText: async () => ({ texted: true }),
  sendEmail: async (to: string, subject: string, text: string) => (h.emails.push({ to, subject, text }), { sent: true }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { processSolaNotice } from "@/lib/sola-notice";
import { orderNumber } from "@/lib/orders";
import { erevCandleLighting } from "@/lib/jewish-calendar";
import { holdForCardPage } from "@/lib/late-payment";
import { reviewPaidAfterCutoff } from "@/lib/paid-after-cutoff";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes); // the times this file was written with (closing line, Dec 1, 2026)

afterEach(() => vi.useRealTimers());
const etString = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }).replace(",", "");

async function groupOrders(holdUntil: Date, days: number) {
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${Math.random()}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${Math.random()}`, priceCents: 20000, quantity: 1 }).returning();
  const [cu] = await db.insert(schema.customers).values({ name: "Yossi Friedman", phone: "+18455551234", email: "customer@example.com" }).returning();
  const ids: number[] = [];
  for (let i = 0; i < days; i++) {
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", customerId: cu.id, eventDate: `2026-12-${8 + 2 * i}`.replace(/-(\d)$/, "-0$1"), pickupDate: `2026-12-${9 + 2 * i}`.replace(/-(\d)$/, "-0$1"), deliveryAddress: "12 Forest Road, Monroe, NY 10950", subtotalCents: 20000, totalCents: 20000, holdExpiresAt: holdUntil }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
    ids.push(o.id);
  }
  if (days > 1) await db.update(schema.orders).set({ paymentGroupId: ids[0] }).where(eq(schema.orders.customerId, cu.id));
  return ids;
}

async function payLate(ids: number[], ref: string) {
  const candles = erevCandleLighting("2026-12-04")!;
  const cutoff = new Date(candles.getTime() - 15 * 60_000);
  const opened = new Date(cutoff.getTime() - 60_000);
  const paid = new Date(cutoff.getTime() + 2 * 60_000);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(opened);
  await holdForCardPage(ids, opened);
  vi.setSystemTime(new Date(paid.getTime() + 20_000));
  const r = await processSolaNotice({ xResult: "A", xStatus: "Approved", xCommand: "cc:sale", xInvoice: `HU-${orderNumber(ids[0])}`, xRefNum: ref, xAmount: (200 * ids.length).toFixed(2), xAuthAmount: (200 * ids.length).toFixed(2), xMaskedCardNumber: "4xxxxxxxxxxx1111", xEnteredDate: etString(paid) });
  expect(await r.text()).toBe("ok");
  vi.setSystemTime(new Date("2026-12-06T15:00:00Z")); // Sunday: the Owner reviews
}

describe("A5: Confirm pressed twice", () => {
  it("the customer gets the payment-received text and email once", async () => {
    const [id] = await groupOrders(new Date("2026-12-04T21:00:00Z"), 1);
    await payLate([id], "late-a5");
    h.texts.length = 0;
    h.emails.length = 0;
    const r = await Promise.all([reviewPaidAfterCutoff(id, "confirm", null), reviewPaidAfterCutoff(id, "confirm", null)]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(h.texts).toHaveLength(1);
    expect(h.emails.filter((e) => e.to === "customer@example.com")).toHaveLength(1);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
    expect(o.status).toBe("CONFIRMED");
  });
});
