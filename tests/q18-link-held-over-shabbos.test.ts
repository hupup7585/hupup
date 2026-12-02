import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Q18, option b (Abraham, Tue Dec 1, 2026, 10:58 PM ET): a payment link sent before the Shabbos cut-off and not paid
 * when the cut-off comes is never cancelled and the order never released. Over Shabbos the link shows the approved
 * closed notice; it opens again at Shabbos end (Rabbeinu Tam) for the Admin window (two hours, 11:04 PM ET), then
 * expires. The items stay held until that window ends, also when nobody opens the link over Shabbos. No phone welcome
 * back for that order. New York times, Friday Jan 15, 2027: cut-off 4:22 PM; Shabbos ends Saturday 6:05 PM; the two
 * hours end 8:05 PM (Sunday 01:05 UTC).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.9", "user-agent": "UA" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { payToken } from "@/lib/rental-terms";
import { linkExpired } from "@/lib/late-payment";
import { getPaymentGroup } from "@/lib/orders";
import { holdSentLinksOverShabbes, paymentsClosedLine } from "@/lib/payments-closed";
import { getUsage } from "@/lib/availability";
import { releaseExpired } from "@/lib/orders";
import { saveSetting } from "@/lib/settings";
import { readFileSync } from "node:fs";
import { agreeAndPayAction } from "@/app/pay/[orderId]/actions";
import { oldClosingTimes } from "./helpers/old-closing-times";
beforeAll(oldClosingTimes); // the times this file was written with (closing line, Dec 1, 2026)

const at = (iso: string) => {
  vi.setSystemTime(new Date(iso));
  process.env.HUP_CALENDAR_NOW = iso;
};
async function agree(orderId: number): Promise<string> {
  try {
    const r = await agreeAndPayAction(orderId, payToken(orderId), true);
    return r?.error ? `error: ${r.error}` : "no answer";
  } catch (e) {
    const digest = String((e as { digest?: string }).digest ?? (e as Error).message);
    return /NEXT_REDIRECT/.test(digest) ? `redirect: ${digest}` : `throws: ${digest}`;
  }
}
let n = 0;
/** A Friday-delivery booking with one castle (1 in stock), its link's hold ending at `holdEnds`. */
async function fridayBooking(eventDate: string, holdEnds: Date, linkHoldKind: string | null = "phone") {
  const [c] = await db.insert(schema.categories).values({ name: `Bounce ${++n}`, sortOrder: n }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${n}`, priceCents: 15000, quantity: 1 }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate, pickupDate: eventDate, subtotalCents: 15000, totalCents: 15000, deliveryAddress: "12 Forest Road, Monroe, NY 10950", holdExpiresAt: holdEnds, linkHoldKind } as never)
    .returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
  return { o, p };
}
const hold = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].holdExpiresAt!.toISOString().slice(0, 16);

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  process.env.AUTH_SECRET = "test-secret";
  process.env.SOLA_PAYMENTSITE_NAME = "hupupsandbox";
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterAll(() => {
  vi.useRealTimers();
  process.env.HUP_CALENDAR_NOW = "2026-11-17T17:00:00Z";
});
const status = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].status;
// the stock count (it runs the Shabbos hold first; it compares with the database clock, so the hold time is checked too)
const used = async (productId: number, day: string) => (await getUsage(day, day, [productId])).get(productId)?.get(day)?.event ?? 0;

describe("Q18: a payment link sent before the Shabbos cut-off stays held through Shabbos and its two hours", () => {
  it("sent 4:15 PM (held to 4:25 PM), never opened over Shabbos: held, not released; closed notice; payable after Shabbos", async () => {
    at("2027-01-15T21:15:00Z");
    const { o, p } = await fridayBooking("2027-01-18", new Date("2027-01-15T21:25:00Z"));
    at("2027-01-16T17:00:00Z"); // Shabbos noon: nobody opened it, its own hold ran out at 4:25 PM
    expect(await used(p.id, "2027-01-18")).toBe(1); // the stock check holds it first
    expect(await hold(o.id)).toBe("2027-01-17T01:05"); // until the link stops working (8:05 PM)
    await releaseExpired();
    expect(await status(o.id)).toBe("PENDING_PAYMENT"); // never released or cancelled
    expect(await paymentsClosedLine()).toMatch(/^Our payments are closed for Shabbos, .* stay open for two hours, until 8:05 PM\./);
    expect(await agree(o.id)).toMatch(/^error: Our payments are closed for Shabbos/);
    at("2027-01-16T23:35:00Z"); // 6:35 PM: open again
    expect(await agree(o.id)).toMatch(/^redirect: .*hupupsandbox/);
  });

  it("then expires when the two hours end (8:06 PM): the hold release ends it", async () => {
    at("2027-01-15T21:15:00Z");
    const { o, p } = await fridayBooking("2027-01-18", new Date("2027-01-15T21:25:00Z"));
    at("2027-01-16T17:00:00Z");
    await holdSentLinksOverShabbes();
    at("2027-01-17T01:04:00Z"); // 8:04 PM
    expect(await linkExpired((await getPaymentGroup(o.id))!.orders)).toBe(false);
    at("2027-01-17T01:06:00Z"); // 8:06 PM
    expect(await linkExpired((await getPaymentGroup(o.id))!.orders)).toBe(true);
    expect(await agree(o.id)).toBe("error: This payment link has expired.");
  });

  it("nobody checked over Shabbos: the first stock check after Shabbos (in the two hours) still holds it, while its item is free", async () => {
    at("2027-01-15T21:15:00Z");
    const { o, p } = await fridayBooking("2027-01-18", new Date("2027-01-15T21:25:00Z"));
    at("2027-01-16T23:10:00Z"); // 6:10 PM, Shabbos out: the phone's first booking check
    expect(await used(p.id, "2027-01-18")).toBe(1);
    expect(await hold(o.id)).toBe("2027-01-17T01:05");
  });

  it("its item taken by someone else first: not taken back (the existing expired handling)", async () => {
    at("2027-01-15T21:15:00Z");
    const { o, p } = await fridayBooking("2027-01-18", new Date("2027-01-15T21:25:00Z"));
    const [other] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-01-18", pickupDate: "2027-01-18", subtotalCents: 15000, totalCents: 15000 }).returning();
    await db.insert(schema.orderItems).values({ orderId: other.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
    at("2027-01-16T17:00:00Z");
    expect(await holdSentLinksOverShabbes()).not.toContain(o.id);
    expect(await hold(o.id)).toBe("2027-01-15T21:25");
  });

  it("not touched: a hold that ended before the cut-off, a cart with no link sent, a paid order", async () => {
    at("2027-01-15T19:00:00Z");
    const { o: ended } = await fridayBooking("2027-01-18", new Date("2027-01-15T19:10:00Z"));
    const { o: cart } = await fridayBooking("2027-01-18", new Date("2027-01-15T21:30:00Z"), null);
    const { o: paid } = await fridayBooking("2027-01-18", new Date("2027-01-15T21:30:00Z"));
    await db.update(schema.orders).set({ paidCents: 5000 }).where(eq(schema.orders.id, paid.id));
    at("2027-01-16T17:00:00Z");
    const held = await holdSentLinksOverShabbes();
    for (const id of [ended.id, cart.id, paid.id]) expect(held).not.toContain(id);
    expect(await hold(ended.id)).toBe("2027-01-15T19:10");
    expect(await hold(cart.id)).toBe("2027-01-15T21:30");
  });

  it("a weekday: nothing is done", async () => {
    at("2027-01-12T17:00:00Z"); // Tuesday noon
    const { o } = await fridayBooking("2027-01-18", new Date("2027-01-12T17:05:00Z"));
    expect(await holdSentLinksOverShabbes()).toEqual([]);
    expect(await hold(o.id)).toBe("2027-01-12T17:05");
  });

  it("the window is editable in Admin: 90 minutes holds until 7:35 PM", async () => {
    await saveSetting("payReopenWindowMinutes" as never, "90" as never, null, "test");
    try {
      at("2027-01-15T21:15:00Z");
      const { o } = await fridayBooking("2027-01-18", new Date("2027-01-15T21:25:00Z"));
      at("2027-01-16T17:00:00Z");
      await holdSentLinksOverShabbes();
      expect(await hold(o.id)).toBe("2027-01-17T00:35");
    } finally {
      await saveSetting("payReopenWindowMinutes" as never, "120" as never, null, "test");
    }
  });

  it("no phone welcome back for that order; the hold runs before every stock count and the hold release", () => {
    const flow = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(flow).toContain("a.action = 'pay.link_refused_shabbes'");
    expect(readFileSync("src/lib/availability.ts", "utf8")).toContain("holdSentLinksOverShabbes()");
    expect(readFileSync("src/lib/orders.ts", "utf8")).toContain("holdSentLinksOverShabbes()");
  });
});
