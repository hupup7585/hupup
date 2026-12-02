import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Invoice design (Abraham, Nov 29, 2026, 12:23-12:56 AM ET + D7 at 3:00 PM, final and approved; built after PHONE READY):
 *  1-3 header: "Hup Up Attractions Inc.", "The Rental For All Your Occasions", (845) 777-7585, hupupattractions.com,
 *      info@hupupattractions.com; no street address. 4 the logo top right. 5 INVOICE + Paid (green) / Unpaid (red) (Q49, Dec 1) from
 *      the real balance; order number, then date. 6-8 ITEM / QTY / PRICE / AMOUNT, "Category - Item" with its date under
 *      it, first-day items first, each second-day line "{date} – Second day (50% off)"; two full days: full price, no
 *      50% label. 9 "Rentals subtotal", Delivery, Subtotal, Sales tax, Total, payments, Total due. 10 D7 "Paid:" then
 *      "Total due:". 11 no terms line. 13 every word on Settings > Wording (Reset to original, Undo last change).
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireOwner: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), redirect: () => undefined }));

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { clearWordsCache, loadWords } from "@/lib/customer-words";
import { docDetail, docFromBooking } from "@/lib/invoices";
import InvoiceDocument from "@/components/InvoiceDocument";

const P: Record<string, number> = {};
beforeAll(async () => {
  const [jb] = await db.insert(schema.categories).values({ name: "Jumping Balloon", sortOrder: 1, active: true }).returning();
  const [ob] = await db.insert(schema.categories).values({ name: "Ocean Balls", sortOrder: 2, active: true }).returning();
  P.wheel = (await db.insert(schema.products).values({ categoryId: jb.id, name: "Wheel Thrill", priceCents: 16500, quantity: 2, active: true, sortOrder: 1 }).returning())[0].id;
  P.balls = (await db.insert(schema.products).values({ categoryId: ob.id, name: "200 Ocean Balls", priceCents: 1000, quantity: 9, active: true, sortOrder: 2 }).returning())[0].id;
});

let phone = 7000;
async function order(o: { eventDate?: string; items: [number, number][]; delivery?: number; tax?: number; offer?: number; note?: string | null; pickupDate?: string }) {
  const [c] = await db.insert(schema.customers).values({ phone: `+1845555${++phone}`, name: "Yossi Friedman", email: "customer@example.com" }).returning();
  const rentals = o.items.reduce((n, [, cents]) => n + cents, 0) - (o.offer ?? 0);
  const total = rentals + (o.delivery ?? 0) + (o.tax ?? 0);
  const ev = o.eventDate ?? "2026-11-30";
  const [row] = await db
    .insert(schema.orders)
    .values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: ev, pickupDate: o.pickupDate ?? "2026-12-01", subtotalCents: rentals, deliveryFeeCents: o.delivery ?? 0, taxCents: o.tax ?? 0, totalCents: total, offerDiscountCents: o.offer ?? 0, offerNote: o.note ?? null, deliveryAddress: "12 Forest Road, Monroe, NY 10950" } as never)
    .returning();
  for (const [pid, cents] of o.items) await db.insert(schema.orderItems).values({ orderId: row.id, productId: pid, qty: 1, unitPriceCents: cents });
  return { id: row.id, total };
}
async function pay(orderId: number, cents: number) {
  await db.insert(schema.bookEntries).values({ entryDate: "2026-11-30", kind: "income", amountCents: cents, orderId, method: "sola" });
}
async function render(orderId: number) {
  await loadWords();
  // one open invoice per booking (deep check Nov 30 21:00 E8): each render replaces the last, as invoiceForOrder does
  await db.update(schema.bookInvoices).set({ status: "void" }).where(eq(schema.bookInvoices.orderId, orderId));
  const inv = await docFromBooking(orderId, "invoice", null);
  const d = (await docDetail(inv.id))!;
  return { d, html: renderToStaticMarkup(createElement(InvoiceDocument, { d })).replace(/&#x27;/g, "'") };
}
const header = (html: string) => html.slice(html.indexOf("data-invoice-header"), html.indexOf("</header>"));

describe("the invoice design", () => {
  it("a) one-day order, paid in full: PAID in green; the header; no street address, no terms line", async () => {
    const o = await order({ items: [[P.wheel, 16500]], delivery: 1500, tax: 1463 });
    await pay(o.id, o.total);
    const { html } = await render(o.id);
    const h = header(html);
    for (const t of ["Hup Up Attractions Inc.", "The Rental For All Your Occasions", "(845) 777-7585", "hupupattractions.com", "info@hupupattractions.com"]) expect(h).toContain(t);
    expect(h).toContain("data-invoice-logo");
    expect(h.indexOf("data-invoice-business")).toBeLessThan(h.indexOf("data-invoice-logo")); // the name block left, the logo right
    expect(html).toMatch(/data-invoice-badge="paid"[^>]*>Paid</);
    expect(html).toMatch(/bg-\[#13895C\][^>]*data-invoice-badge="paid"/);
    expect(h).not.toMatch(/Forest Road|Monroe|Suite|Unit/);
    expect(html).not.toMatch(/terms/i);
    expect(html).not.toContain("hupupattractions@gmail.com");
  });

  it("b) the same order with a balance due: UNPAID in red; Total due = total minus payments", async () => {
    const o = await order({ items: [[P.wheel, 16500]], delivery: 1500, tax: 1463 });
    await pay(o.id, 5000);
    const { html, d } = await render(o.id);
    expect(html).toMatch(/bg-\[#C83A2F\][^>]*data-invoice-badge="unpaid"[^>]*>Unpaid</);
    expect(d.balanceCents).toBe(o.total - 5000);
    expect(html).toContain(`Total due:</span><span>$${((o.total - 5000) / 100).toFixed(2)}`);
  });

  it("c) 1.5 days (Wheel Thrill + 200 Ocean Balls): first-day lines, then each item's second day at half price; Rentals subtotal = the lines; delivery in the totals", async () => {
    const o = await order({ items: [[P.wheel, 16500], [P.balls, 1000]], offer: -8750, note: "Closed day: one and a half days", delivery: 1500, pickupDate: "2026-12-02" });
    const { html, d } = await render(o.id);
    expect(d.lines.map((l) => [l.description, l.detail, l.lineCents])).toEqual([
      ["Jumping Balloon - Wheel Thrill", "Mon, Nov 30, 2026", 16500],
      ["Ocean Balls - 200 Ocean Balls", "Mon, Nov 30, 2026", 1000],
      ["Jumping Balloon - Wheel Thrill", "Tue, Dec 1, 2026 – Second day (50% off)", 8250],
      ["Ocean Balls - 200 Ocean Balls", "Tue, Dec 1, 2026 – Second day (50% off)", 500],
      ["Delivery", null, 1500],
    ]);
    expect(html).toContain("Rentals subtotal</span><span>$262.50");
    const totals = html.slice(html.indexOf("data-invoice-totals"));
    expect(totals.indexOf("Rentals subtotal")).toBeLessThan(totals.indexOf("Delivery"));
    expect(totals.indexOf("Delivery")).toBeLessThan(totals.indexOf(">Subtotal<"));
    expect(totals.indexOf(">Subtotal<")).toBeLessThan(totals.indexOf("Sales tax"));
    expect(totals.indexOf("Sales tax")).toBeLessThan(totals.indexOf(">Total<"));
    const table = html.slice(html.indexOf("<table"), html.indexOf("</table>"));
    expect(table).not.toContain("Delivery");
    expect(table).toMatch(/<th[^>]*>Item<\/th>/); // ITEM / QTY / PRICE / AMOUNT (shown in capitals)
    expect(table).toContain('<tr class="border-b-2 border-navy text-left">');
  });

  it("d) two full days (Chanukah): both days at the full price, no 50% label", async () => {
    // Chanukah 5787: Dec 5-12, 2026; a closed day booked from the day before priced as two full days (decisions 38 / 47)
    const o = await order({ eventDate: "2026-12-07", pickupDate: "2026-12-09", items: [[P.wheel, 16500], [P.balls, 1000]], offer: -17500, note: "Closed day: 2 days" });
    const { html, d } = await render(o.id);
    expect(d.lines.map((l) => [l.description, l.detail, l.lineCents])).toEqual([
      ["Jumping Balloon - Wheel Thrill", "Mon, Dec 7, 2026", 16500],
      ["Ocean Balls - 200 Ocean Balls", "Mon, Dec 7, 2026", 1000],
      ["Jumping Balloon - Wheel Thrill", "Tue, Dec 8, 2026", 16500],
      ["Ocean Balls - 200 Ocean Balls", "Tue, Dec 8, 2026", 1000],
    ]);
    expect(html).not.toContain("50% off");
    expect(d.doc.amountCents).toBe(o.total);
  });

  it("e) paid, then the order changed (D7): one invoice with 'Paid:' then 'Total due:'", async () => {
    const o = await order({ items: [[P.wheel, 23247]] });
    await pay(o.id, 23247);
    await db.update(schema.orders).set({ subtotalCents: 30000, totalCents: 30000 }).where(eq(schema.orders.id, o.id));
    await db.update(schema.orderItems).set({ unitPriceCents: 30000 }).where(eq(schema.orderItems.orderId, o.id));
    const { html } = await render(o.id);
    const totals = html.slice(html.indexOf("data-invoice-totals"));
    expect(totals).toContain("Paid:</span><span>$232.47");
    expect(totals).toContain("Total due:</span><span>$67.53");
    expect(totals.indexOf("Paid:")).toBeLessThan(totals.indexOf("Total due:"));
    expect(html).toContain('data-invoice-badge="unpaid"');
  });

  it("f) Settings > Wording: change the tagline, the invoice shows it; Reset to original; Undo last change goes back one step", async () => {
    const { saveWordsAction, resetWordsAction, undoWordsAction } = await import("@/app/admin/(app)/owner-settings/words/actions");
    const o = await order({ items: [[P.wheel, 16500]] });
    const fd = (x: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries(x)) f.set(k, v);
      return f;
    };
    const tagline = async () => {
      clearWordsCache();
      return header((await render(o.id)).html);
    };
    await saveWordsAction(fd({ section: "invoice", id: "invoice.tagline", text: "Rentals for every simcha" }));
    expect(await tagline()).toContain("Rentals for every simcha");
    await saveWordsAction(fd({ section: "invoice", id: "invoice.tagline", text: "Second words" }));
    await undoWordsAction(fd({ section: "invoice", id: "invoice.tagline" }));
    expect(await tagline()).toContain("Rentals for every simcha"); // one step back
    await resetWordsAction(fd({ section: "invoice", id: "invoice.tagline" }));
    expect(await tagline()).toContain("The Rental For All Your Occasions");
    const { checkWords } = await import("@/lib/customer-words");
    expect(checkWords("invoice.order", "Booking")).toMatch(/order/); // the {order} blank is guarded
  });

  it("g) hupupattractions@gmail.com is in no invoice template", () => {
    const walk = (p: string): string[] => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => walk(join(p, f))) : [p]);
    const files = ["src/components/InvoiceDocument.tsx", "src/lib/invoices.ts", "src/lib/invoice-send.ts", "src/lib/invoice-share.ts", "src/app/invoice"].flatMap((p) => walk(p));
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toContain("hupupattractions@gmail.com");
  });

  it("h) the email and the Send invoice button show the same design: they link to the customer's invoice page, which prints the same invoice", () => {
    const page = readFileSync("src/app/invoice/[id]/page.tsx", "utf8");
    expect(page).toContain("<InvoiceDocument");
    const send = readFileSync("src/lib/invoice-send.ts", "utf8");
    expect(send).toContain("invoiceCustomerLink(inv.id)");
    const admin = readFileSync("src/app/admin/(app)/bookkeeping/invoice/[id]/page.tsx", "utf8");
    expect(admin).toContain("<InvoiceDocument");
  });
});
