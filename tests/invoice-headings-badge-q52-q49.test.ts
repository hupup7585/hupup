import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * Q52 (Abraham, Dec 1, 2026, 10:44 PM ET): headings "Delivery Address" and "Items" on every invoice and receipt, so the
 * address and the items no longer run together. Q49 (10:45 PM ET): the badge reads "Paid" or "Unpaid" (no ALL CAPS).
 * Both are editable on Settings > Wording. One InvoiceDocument draws the Admin screen, the customer's emailed invoice
 * link and the printed copy.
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

import { readFileSync } from "node:fs";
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

const fd = (x: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(x)) f.set(k, v);
  return f;
};
const pos = (html: string, s: string) => html.indexOf(s);

describe("Q52: Delivery Address and Items headings", () => {
  it("the delivery address sits under 'Delivery Address', after Bill to, and the items under 'Items'", async () => {
    const o = await order({ items: [[P.wheel, 16500]], delivery: 1500 });
    const { html } = await render(o.id);
    expect(html).toMatch(/data-invoice-delivery-address="true"><div class="[^"]*">Delivery Address<\/div><div>12 Forest Road, Monroe, NY 10950<\/div>/);
    expect(html).toMatch(/data-invoice-items-heading="true">Items<\/div><table/);
    // order: Bill to (name), then Delivery Address, then Items, then the item lines
    const [bill, name, addr, items, line] = ["Bill To", "Yossi Friedman", "Delivery Address", "data-invoice-items-heading", "Jumping Balloon - Wheel Thrill"].map((s) => pos(html, s));
    expect(bill).toBeGreaterThan(-1);
    expect(bill < name && name < addr && addr < items && items < line).toBe(true);
    expect(html.split("12 Forest Road").length - 1).toBe(1); // the address once, not also under Bill to
    expect(html).not.toMatch(/uppercase/);
  });

  it("a hand-made invoice (no booking): its typed billing address stays under Bill to, no Delivery Address heading; Items still shows", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const html = renderToStaticMarkup(createElement(InvoiceDocument, { d: { doc: { id: 1, kind: "invoice", number: "INV-9", issueDate: "2026-12-01", dueDate: "2026-12-01", orderId: null, customerName: "Sam", billingAddress: "5 Main St, Monroe, NY 10950", customerEmail: null, customerPhone: null, taxExempt: false, exemptCertNo: null, subtotalCents: null, discountCents: 0, taxCents: 0, amountCents: 1000, depositRequiredCents: 0, notes: null, status: "issued" }, lines: [], payments: [], paidCents: 0, creditCents: 0, balanceCents: 1000 } as never }));
    expect(html).not.toContain("Delivery Address");
    expect(pos(html, "Sam")).toBeLessThan(pos(html, "5 Main St"));
    expect(html).toContain(">Items</div>");
  });

  it("both headings are editable on Settings > Wording, and Reset to original brings them back", async () => {
    const { saveWordsAction, resetWordsAction } = await import("@/app/admin/(app)/owner-settings/words/actions");
    const o = await order({ items: [[P.wheel, 16500]] });
    await saveWordsAction(fd({ section: "invoice", id: "invoice.deliveryAddressHeading", text: "Deliver To" }));
    await saveWordsAction(fd({ section: "invoice", id: "invoice.itemsHeading", text: "Your Rentals" }));
    clearWordsCache();
    let html = (await render(o.id)).html;
    expect(html).toContain(">Deliver To</div>");
    expect(html).toContain(">Your Rentals</div>");
    await resetWordsAction(fd({ section: "invoice", id: "invoice.deliveryAddressHeading" }));
    await resetWordsAction(fd({ section: "invoice", id: "invoice.itemsHeading" }));
    clearWordsCache();
    html = (await render(o.id)).html;
    expect(html).toContain(">Delivery Address</div>");
    expect(html).toContain(">Items</div>");
  });
});

describe("Q49: the badge reads Paid or Unpaid, not ALL CAPS", () => {
  it("paid in full: 'Paid' (green); a balance due: 'Unpaid' (red)", async () => {
    const a = await order({ items: [[P.wheel, 16500]] });
    await pay(a.id, a.total);
    expect((await render(a.id)).html).toMatch(/bg-\[#13895C\][^>]*data-invoice-badge="paid"[^>]*>Paid</);
    const b = await order({ items: [[P.wheel, 16500]] });
    expect((await render(b.id)).html).toMatch(/bg-\[#C83A2F\][^>]*data-invoice-badge="unpaid"[^>]*>Unpaid</);
    const src = readFileSync("src/components/InvoiceDocument.tsx", "utf8");
    expect(src).not.toMatch(/uppercase/);
  });

  it("editable in Admin; the old ALL-CAPS words saved before read as the new words", async () => {
    const { saveWordsAction, resetWordsAction } = await import("@/app/admin/(app)/owner-settings/words/actions");
    const b = await order({ items: [[P.wheel, 16500]] });
    await saveWordsAction(fd({ section: "invoice", id: "invoice.badgeUnpaid", text: "UNPAID" }));
    clearWordsCache();
    expect((await render(b.id)).html).toMatch(/data-invoice-badge="unpaid"[^>]*>Unpaid</);
    await saveWordsAction(fd({ section: "invoice", id: "invoice.badgeUnpaid", text: "Balance Due" }));
    clearWordsCache();
    expect((await render(b.id)).html).toMatch(/data-invoice-badge="unpaid"[^>]*>Balance Due</);
    await resetWordsAction(fd({ section: "invoice", id: "invoice.badgeUnpaid" }));
    clearWordsCache();
    expect((await render(b.id)).html).toMatch(/data-invoice-badge="unpaid"[^>]*>Unpaid</);
  });
});
