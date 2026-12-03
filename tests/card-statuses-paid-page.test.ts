import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * Card statuses (Abraham, Dec 2, 2026, 3:01 PM ET) on /paid, where Sola's card page sends the customer (website, payment
 * link) or staff (Admin New booking card page) back. An approved result on a signed return marks the order Card
 * Approved (held, nothing paid); the customer sees exactly the page they see today. A typed address marks nothing.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import Paid from "@/app/paid/page";
import { orderNumber } from "@/lib/orders";
import { payToken } from "@/lib/rental-terms";
import { cardStatusOf } from "@/lib/card-status-of";

const page = async (q: Record<string, string>) => renderToStaticMarkup(await Paid({ searchParams: Promise.resolve(q) }));
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
const strip = (html: string) => html.replace(/#\d+|HU-\d+|Order \d+/g, "");
let n = 0;
async function waiting(day = ++n) {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "WEB", eventDate: `2027-03-${String(day).padStart(2, "0")}`, pickupDate: `2027-03-${String(day + 1).padStart(2, "0")}`, subtotalCents: 15000, totalCents: 15000, holdExpiresAt: new Date(Date.now() + 5 * 60_000) } as never).returning();
  return o.id;
}

beforeAll(() => {
  process.env.AUTH_SECRET ??= "test-secret-paid-page-0123456789";
  delete process.env.SOLA_API_KEY; // Sola's report cannot be read here: the sale is "not in Sola's records yet"
});

describe("/paid and Card Approved", () => {
  it("a signed approved return: Card Approved, held, nothing paid; the customer's page is the same as before", async () => {
    const id = await waiting();
    const other = await waiting(n); // the same day, the same page without the approval mark, for comparison
    const html = await page({ invoice: `HU-${orderNumber(id)}`, xResult: "A", xRefNum: "700001", xAuthAmount: "150.00", t: payToken(id) });
    const o = await get(id);
    expect(cardStatusOf(o)).toBe("CARD_APPROVED");
    expect([o.status, o.paidCents]).toEqual(["PENDING_PAYMENT", 0]);
    expect(o.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 59 * 60_000);
    expect(html).not.toContain("data-paid-confirmed"); // never "confirmed" before Sola's records show it
    expect(html).not.toContain("Payment Did Not Go Through");
    expect(html).not.toContain("Card Approved"); // the staff name never shows to the customer
    // the same page a customer saw before this change (no mark on the other order)
    await db.update(schema.orders).set({ paymentResult: "card_approved" }).where(eq(schema.orders.id, other));
    const before = await page({ invoice: `HU-${orderNumber(other)}`, xResult: "A", xRefNum: "700002", xAuthAmount: "150.00", t: payToken(other) });
    expect(strip(html)).toBe(strip(before));
  });

  it("a typed address (no token): nothing is marked", async () => {
    const id = await waiting();
    await page({ invoice: `HU-${orderNumber(id)}`, xResult: "A", xRefNum: "700003", xAuthAmount: "150.00" });
    expect((await get(id)).paymentResult).toBeNull();
  });

  it("a declined return: nothing is marked approved", async () => {
    const id = await waiting();
    const html = await page({ invoice: `HU-${orderNumber(id)}`, xResult: "D", xRefNum: "700004", t: payToken(id) });
    expect((await get(id)).paymentResult).not.toBe("card_approved");
    expect(html).toContain("Payment Did Not Go Through");
  });
});
