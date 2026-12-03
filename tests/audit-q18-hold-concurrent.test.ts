import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Long list A audit (Dec 3, 2026): two requests at the same time. The Q18 hold used one module flag for "already
 * inside", so a second request (the hold release) running alongside skipped the hold and released the link order.
 * Setup copied from q18-link-held-over-shabbos.test.ts.
 *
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

describe("audit: the Shabbos hold is not skipped by a request running at the same time", () => {
  it("a stock check and the hold release together: the link order stays held", async () => {
    at("2027-01-15T21:15:00Z");
    const { o, p } = await fridayBooking("2027-01-18", new Date("2027-01-15T21:25:00Z"));
    at("2027-01-16T17:00:00Z"); // Shabbos noon, its own hold ran out at 4:25 PM
    await Promise.all([used(p.id, "2027-01-18"), releaseExpired()]);
    expect(await status(o.id)).toBe("PENDING_PAYMENT");
    expect(await hold(o.id)).toBe("2027-01-17T01:05");
  });
  it("two holds at once both finish; a nested call inside one is still skipped", async () => {
    at("2027-01-15T21:15:00Z");
    const a = await fridayBooking("2027-01-18", new Date("2027-01-15T21:25:00Z"));
    at("2027-01-16T17:00:00Z");
    const [x, y] = await Promise.all([holdSentLinksOverShabbes(), holdSentLinksOverShabbes()]);
    expect([...x, ...y]).toContain(a.o.id);
    expect(await hold(a.o.id)).toBe("2027-01-17T01:05");
    expect(readFileSync("src/lib/payments-closed.ts", "utf8")).toMatch(/new AsyncLocalStorage<true>\(\)/);
  });
});
