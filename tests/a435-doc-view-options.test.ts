import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Abraham's list (Dec 3, 2026), invoices and quotes: document view options A418 A435 A436 A439 A440 A442 A443 A444 on
   the one InvoiceDocument (Admin and the customer's link). Every switch Off = the document exactly as today. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { approvedAll } from "./helpers/approved-words";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { docDetail, docFromBooking } from "@/lib/invoices";
import { docViewFor, languageWords } from "@/lib/doc-view";
import InvoiceDocument from "@/components/InvoiceDocument";

const D = SETTING_DEFAULTS as unknown as Record<string, unknown>;
let n = 0;
async function bookingDoc(kind: "invoice" | "quote") {
  n += 1;
  const [u] = await db.insert(schema.adminUsers).values({ name: "Dina Office", phone: `+18455550${String(n).padStart(3, "0")}`, role: "secretary" } as never).returning();
  const [cat] = await db.insert(schema.categories).values({ name: `Bouncers ${n}`, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle Bouncer", priceCents: 20000, quantity: 3, active: true, sortOrder: 1, imageUrl: "/items/castle.jpg", details: { Blower: "1 hp", Weight: "200 lb" } } as never).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-05-02", pickupDate: "2027-05-03", subtotalCents: 40000, deliveryFeeCents: 0, taxCents: 0, totalCents: 40000, deliveryAddress: "5 Main St, Monroe", eventDetails: { guests: "80", eventType: "Birthday" } } as never).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 2, unitPriceCents: 20000 });
  const doc = await docFromBooking(o.id, kind, u.id);
  return (await docDetail(doc.id))!;
}
const html = (d: Awaited<ReturnType<typeof bookingDoc>>, view: Record<string, unknown>) => renderToStaticMarkup(createElement(InvoiceDocument, { d: { ...d, view } as never }));

describe("document view options", () => {
  it("every switch starts Off (or at today's choice) and then adds nothing", async () => {
    for (const k of ["docItemPhotosOn", "docHidePriceQtyOn", "docHideLineDetailOn", "docShowEventOn", "docShowSenderOn"]) expect(D[k], k).toBe(false);
    expect(D.docPrintDetails).toBe("");
    expect(D.docAccentColor).toBe("today");
    expect(D.docFontSize).toBe("normal");
    expect(D.docLanguage).toBe("english");
    for (const k of ["docAccentColor", "docFontSize", "docLanguage"]) expect(configDef(k)?.type, k).toBe("choice");
    const d = await bookingDoc("quote");
    expect(await docViewFor(d, D, true)).toEqual({});
    expect(await docViewFor(d, D, false)).toEqual({});
    // Off renders the same as no view at all (today)
    expect(html(d, await docViewFor(d, D, true))).toBe(html(d, {}));
  });

  it("A435 / A436: Quantity and Price columns and the small line under items can be left out", async () => {
    const d = await bookingDoc("invoice");
    const before = html(d, {});
    expect(before).toContain("Qty");
    expect(before).toContain("data-invoice-line-detail");
    const after = html(d, await docViewFor(d, { docHidePriceQtyOn: true, docHideLineDetailOn: true }, true));
    expect(after).not.toContain("Qty");
    expect(after).not.toContain(">Price<");
    expect(after).not.toContain("data-invoice-line-detail");
    expect(after).toContain("$400.00"); // the amount stays
  });

  it("A418: item photos only on quotes; A442: chosen equipment details print", async () => {
    const q = await bookingDoc("quote");
    const v = await docViewFor(q, { docItemPhotosOn: true, docPrintDetails: "Blower\nColor" }, true);
    const out = html(q, v);
    expect(out).toContain('src="/items/castle.jpg"');
    expect(out).toContain("Blower: 1 hp");
    expect(out).not.toContain("Weight");
    const inv = await bookingDoc("invoice");
    expect((await docViewFor(inv, { docItemPhotosOn: true }, true)).photos).toBeUndefined();
  });

  it("A439 / A440: guest count, event type and who prepared it, only in Abraham's approved labels", async () => {
    const d = await bookingDoc("invoice");
    const notYet = await docViewFor(d, { docShowEventOn: true, docShowSenderOn: true }, true);
    expect([notYet.event, notYet.sender]).toEqual([undefined, undefined]); // Admin deep audit Dec 4: no approved words, no lines
    const out = html(d, await docViewFor(d, { docShowEventOn: true, docShowSenderOn: true, ...approvedAll("docView") }, true));
    expect(out).toContain("Guest count: 80");
    expect(out).toContain("Event type: Birthday");
    expect(out).toContain("Prepared by: Dina Office");
  });

  it("A443: only fixed colors and sizes; anything else is today", async () => {
    const d = await bookingDoc("invoice");
    const v = await docViewFor(d, { docAccentColor: "teal", docFontSize: "large" }, true);
    expect(v).toEqual({ accent: "#0F766E", large: true });
    expect(html(d, v)).toContain("data-doc-large");
    expect(await docViewFor(d, { docAccentColor: "red;background:url(x)" }, true)).toEqual({});
  });

  it("A444: draft headings in Admin only until Abraham approves them", async () => {
    expect([SETTING_DEFAULTS.docLanguageSpanishApproved, SETTING_DEFAULTS.docLanguageFrenchApproved]).toEqual([false, false]);
    expect(languageWords({ docLanguage: "spanish" }, true)).toBeUndefined();
    expect(languageWords({ docLanguage: "spanish" }, false)?.["invoice.titleInvoice"]).toBe("Factura");
    expect(languageWords({ docLanguage: "french", docLanguageFrenchApproved: true }, true)?.["invoice.titleQuote"]).toBe("Devis");
    expect(languageWords({ docLanguage: "french", docLanguageSpanishApproved: true }, true)).toBeUndefined(); // each language its own OK
    expect(languageWords({ docLanguage: "english" }, false)).toBeUndefined();
    const d = await bookingDoc("invoice");
    expect(html(d, await docViewFor(d, { docLanguage: "french" }, false))).toContain("Facture");
  });

  it("both invoice pages pass the document, the customer's as the customer", () => {
    expect(readFileSync("src/app/invoice/[id]/page.tsx", "utf8")).toContain("invoiceViewOptions({ d, customer: true })");
    expect(readFileSync("src/app/admin/(app)/bookkeeping/invoice/[id]/page.tsx", "utf8")).toContain("invoiceViewOptions({ d, customer: false })");
  });
});
