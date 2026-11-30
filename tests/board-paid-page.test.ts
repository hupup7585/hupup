import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/* Board (website item 3, moved to the Admin session): /paid after a late Sola approval shows the paid order, never "did
   not go through" and never a pay button; its lines (second-day lines included) only when Sola's reference matches. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import Paid from "@/app/paid/page";
import { orderNumber } from "@/lib/orders";
import { payToken } from "@/lib/rental-terms";

let id = 0;
beforeAll(async () => {
  process.env.AUTH_SECRET ??= "test-secret-paid-page-0123456789";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloon" } as never).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 1 } as never).returning();
  // Thursday to Sunday, paid in full by a late approval (reference SOLA-LATE)
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-01-21", pickupDate: "2027-01-25", subtotalCents: 30000, totalCents: 32000, deliveryFeeCents: 2000, taxCents: 0, taxPercent: "0", paidCents: 32000, offerDiscountCents: -10000, offerNote: "Thursday to Sunday: 1.5 times the rental", solaRefNum: "SOLA-LATE" } as never).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  id = o.id;
});
const page = async (q: Record<string, string>) => renderToStaticMarkup(await Paid({ searchParams: Promise.resolve(q) }));

describe("/paid after a late approval", () => {
  it("an earlier try's 'not approved' result still shows the thank-you when the order is paid; no pay button", async () => {
    // a real return from the card page carries the pay link's signed token (52379c65); W19: only then does paid count
    const html = await page({ invoice: `HU-${orderNumber(id)}`, xResult: "D", xRefNum: "SOLA-EARLIER", t: payToken(id) });
    expect(html).toContain("data-paid-confirmed"); // the signed return shows the paid order (52379c65)
    expect(html).not.toContain("Payment Did Not Go Through");
    expect(html).not.toMatch(/<button|Pay now|\/pay\//);
  });
  it("with the matching reference: the paid lines, the second day on its own line", async () => {
    const html = await page({ invoice: `HU-${orderNumber(id)}`, xResult: "A", xRefNum: "SOLA-LATE" });
    expect(html).toContain("data-paid-lines");
    expect(html).toContain("1 × Castle");
    expect(html).toMatch(/Second day \(50% off\)[\s\S]*\$100\.00/);
    expect(html).not.toMatch(/<button|\/pay\//);
  });
  it("W19: a typed address (no token, no matching reference) never tells a paid order from an unpaid one", async () => {
    const [u] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-02-03", pickupDate: "2027-02-04", subtotalCents: 5000, totalCents: 5000 } as never).returning();
    const paidTyped = await page({ invoice: `HU-${orderNumber(id)}`, xResult: "D" });
    const unpaidTyped = await page({ invoice: `HU-${orderNumber(u.id)}`, xResult: "D" });
    expect(paidTyped).toContain("Payment Did Not Go Through");
    expect(paidTyped.replace(/#\d+|HU-\d+/g, "")).toBe(unpaidTyped.replace(/#\d+|HU-\d+/g, ""));
  });
  it("a real decline on an unpaid order still says it did not go through", async () => {
    const [u] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-02-01", pickupDate: "2027-02-02", subtotalCents: 5000, totalCents: 5000 } as never).returning();
    expect(await page({ invoice: `HU-${orderNumber(u.id)}`, xResult: "D" })).toContain("Payment Did Not Go Through");
  });
});
