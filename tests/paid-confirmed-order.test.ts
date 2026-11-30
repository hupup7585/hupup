import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * Abraham, Nov 30, 2026, 12:44 AM ET (final): /paid, after a customer pays by payment link, shows their order (order
 * number, dates, items, total paid, balance if any) under "Thank you, your payment was received and your order is
 * confirmed." That line shows only when the Sola approval is recorded on the order and the return is signed; a payment
 * not yet recorded shows the order without the line and checks again for up to 1 minute; a tampered or unsigned return
 * never shows the line or the order. The line is editable in Admin with a plain explanation.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import Paid from "@/app/paid/page";
import { orderNumber } from "@/lib/orders";
import { payToken } from "@/lib/rental-terms";
import { configExplanation } from "@/lib/config-explanations";
import { specFor } from "@/lib/config-registry";
import { SETTING_DEFAULTS } from "@/lib/settings";

const LINE = "Thank you, your payment was received and your order is confirmed.";
let paid = 0;
let waiting = 0;
let partly = 0;
beforeAll(async () => {
  process.env.AUTH_SECRET = "test-secret";
  process.env.PUBLIC_BASE_URL = "https://hupup.example";
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloon" } as never).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 20000, quantity: 3 } as never).returning();
  const order = async (v: Record<string, unknown>) => {
    const [o] = await db.insert(schema.orders).values({ channel: "PHONE", eventDate: "2027-02-14", pickupDate: "2027-02-15", subtotalCents: 20000, totalCents: 21622, deliveryFeeCents: 0, taxCents: 1622, taxPercent: "8.125", ...v } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
    return o.id;
  };
  paid = await order({ status: "CONFIRMED", paidCents: 21622, paymentMethod: "sola", solaRefNum: "SOLA-OK-1" });
  waiting = await order({ status: "PENDING_PAYMENT", paidCents: 0, holdExpiresAt: new Date(Date.now() + 10 * 60_000) });
  partly = await order({ status: "CONFIRMED", paidCents: 10000, paymentMethod: "sola", solaRefNum: "SOLA-PART" });
});
const page = async (q: Record<string, string>) => renderToStaticMarkup(await Paid({ searchParams: Promise.resolve(q) }));
const inv = (id: number) => `HU-${orderNumber(id)}`;

describe("/paid shows the order under the confirmed line (Abraham, Nov 30, 12:44 AM)", () => {
  it("paid link (signed return, payment recorded): his exact line, then the order: number, dates, items, total paid", async () => {
    const html = await page({ invoice: inv(paid), t: payToken(paid), xResult: "A", xRefNum: "SOLA-OK-1" });
    expect(html).toContain(`data-paid-confirmed="true">${LINE}</h1>`);
    expect(html).toContain(`Order ${orderNumber(paid)}`);
    expect(html).toContain("Delivery</dt>"); // the summary card (Nov 30, 12:57 PM): label and value rows
    expect(html).toContain("Pickup</dt>");
    expect(html).toContain("9:00 AM – 12:00 PM"); // delivery time
    expect(html).toMatch(/data-paid-pickup-time[^>]*>9:00 AM</);
    expect(html).toContain("1 × Castle");
    expect(html).toMatch(/Total Paid<\/dt><dd[^>]*>\$216\.22/);
    expect(html).not.toContain("data-paid-balance"); // nothing left to pay
    expect(html).not.toContain("is being confirmed");
    expect(html).not.toMatch(/<button|\/pay\//);
  });

  it("signed return without Sola's reference in the address: still the line and the order (the token is enough)", async () => {
    const html = await page({ invoice: inv(paid), t: payToken(paid) });
    expect(html).toContain(LINE);
    expect(html).toContain("data-paid-lines");
  });

  it("a balance left: shown under the total paid", async () => {
    const html = await page({ invoice: inv(partly), t: payToken(partly) });
    expect(html).toContain(LINE);
    expect(html).toMatch(/Total Paid<\/dt><dd[^>]*>\$100\.00/);
    expect(html).toMatch(/Balance<\/dt><dd[^>]*>\$116\.22/);
  });

  it("tampered or unsigned return: no line and nothing about the order", async () => {
    for (const q of [
      { invoice: inv(paid) }, // unsigned
      { invoice: inv(paid), t: "not-a-real-token" }, // tampered token
      { invoice: inv(paid), t: payToken(waiting) }, // another order's token
      { invoice: inv(paid), xRefNum: "SOLA-GUESS" }, // a guessed reference
      { invoice: inv(paid), t: payToken(paid).slice(0, -1) + "x" },
    ]) {
      const html = await page(q as unknown as Record<string, string>);
      expect(html, JSON.stringify(q)).not.toContain(LINE);
      expect(html, JSON.stringify(q)).not.toContain("data-paid-lines");
      expect(html, JSON.stringify(q)).not.toContain("Castle");
    }
  });

  it("signed return, payment not recorded yet: the order without the line, 'is being confirmed', and it keeps checking", async () => {
    const html = await page({ invoice: inv(waiting), t: payToken(waiting), xResult: "A", xRefNum: "SOLA-NOT-YET" });
    expect(html).not.toContain(LINE);
    expect(html).toContain("is being confirmed");
    expect(html).toContain("data-paid-lines");
    expect(html).toContain("1 × Castle");
    expect(html).toMatch(/Total Paid<\/dt><dd[^>]*>\$0\.00/);
    const src = readFileSync("src/app/paid/PaidRecheck.tsx", "utf8");
    expect(src).toContain("if (tries >= 12) return;"); // 12 checks
    expect(src).toContain("}, 5000);"); // every 5 seconds: 1 minute in all
    expect(readFileSync("src/app/paid/page.tsx", "utf8")).toContain("{signed && <PaidRecheck tries={tries} />}");
  });

  it("the card page sends the customer back with the signed token", async () => {
    const src = readFileSync("src/lib/sola.ts", "utf8");
    expect(src).toContain("signedReturn = `&t=${payToken(o.orderId)}`;");
    expect(src).toContain("/paid?invoice=${invoiceFor(o.orderId)}${signedReturn}");
  });

  it("the line is editable in Admin as customer words, with a plain explanation", () => {
    expect(SETTING_DEFAULTS.paidConfirmedLine).toBe(LINE);
    expect(specFor("paidConfirmedLine")).toMatchObject({ mode: "edit", wording: true });
    expect(configExplanation("paidConfirmedLine")?.what).toContain("only once the card payment is really recorded");
  });
});
