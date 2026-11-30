import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * Deep check Nov 30 3:00 PM C19 (/paid, claude/bold-ride-b340xq): the day cards paired the delivery details by position,
 * but the price lines (payBreakdown) leave out a cancelled day while the summary keeps one with money on it, so a day
 * could show another day's delivery time and address. Now each card takes its own day's details (by order). Also the
 * card is valid HTML: each label and value is its own <dl>, nothing else sits directly in one. No words changed.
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

let first = 0;
beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloon" } as never).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 3 } as never).returning();
  const order = async (v: Record<string, unknown>) => {
    const [o] = await db.insert(schema.orders).values({ channel: "PHONE", subtotalCents: 20000, totalCents: 21622, deliveryFeeCents: 0, taxCents: 1622, taxPercent: "8.125", paymentMethod: "sola", solaRefNum: "SOLA-C19", ...v } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
    return o.id;
  };
  // day 1 cancelled after a payment (money still on it, e.g. a refund not done yet); day 2 live
  first = await order({ status: "CANCELLED", paidCents: 21622, eventDate: "2027-02-14", pickupDate: "2027-02-15", deliveryAddress: "1 First Street, Monroe, NY 10950" });
  const second = await order({ status: "CONFIRMED", paidCents: 21622, eventDate: "2027-02-21", pickupDate: "2027-02-22", deliveryAddress: "2 Second Street, Monroe, NY 10950" });
  await db.update(schema.orders).set({ paymentGroupId: first }).where(eq(schema.orders.id, first));
  await db.update(schema.orders).set({ paymentGroupId: first }).where(eq(schema.orders.id, second));
});
const page = async () => renderToStaticMarkup(await Paid({ searchParams: Promise.resolve({ invoice: `HU-${orderNumber(first)}`, t: payToken(first) }) }));

describe("C19: /paid day cards take their own day's details", () => {
  it("each day card shows its own address, never the other day's", async () => {
    const html = await page();
    const cards = html.split("data-paid-day").slice(1);
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      const feb21 = /Feb 21, 2027/.test(card);
      if (feb21) {
        expect(card).toContain("2 Second Street");
        expect(card).not.toContain("1 First Street");
      }
    }
    expect(cards.some((c) => /Feb 21, 2027/.test(c) && c.includes("2 Second Street"))).toBe(true);
  });

  it("valid HTML: no <p>, <section> or <ul> directly inside a <dl>", async () => {
    const html = await page();
    for (const dl of html.match(/<dl[^>]*>[\s\S]*?<\/dl>/g) ?? []) expect(dl, dl.slice(0, 80)).not.toMatch(/<(p|section|ul)[\s>]/);
  });
});
