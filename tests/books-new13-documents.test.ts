import { describe, expect, it, vi } from "vitest";

/* New plan A435, A436, A439, A440, A442, A444 (approved Dec 3, 2026, 2:52 PM ET): how invoices, quotes and credit notes
   look, each a Books Option, today's look while empty; new words wait for "Document Words Approved". */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { TODAY_VIEW, docView, parseApproved, parseFieldLines, saveDocFields, DOC_TRANSLATIONS } from "@/lib/books-documents";
import { BOOKS_OPTIONS } from "@/lib/books-options";

const set = (k: string, v: string) => saveSetting(k as never, v as never);

async function setup() {
  const [u] = await db.insert(schema.adminUsers).values({ name: "Sarah", phone: "+18455550111", role: "secretary" } as never).returning();
  const [c] = await db.insert(schema.customers).values({ name: "Cohen", phone: "+18455550122" } as never).returning();
  const [o] = await db.insert(schema.orders).values({ customerId: c.id, channel: "ADMIN", eventDate: "2027-01-10", pickupDate: "2027-01-11", status: "CONFIRMED", eventDetails: { guests: "150", eventType: "Birthday party" } } as never).returning();
  const [doc] = await db.insert(schema.bookInvoices).values({ kind: "invoice", customerName: "Cohen", issueDate: "2027-01-01", dueDate: "2027-01-01", amountCents: 10000, orderId: o.id, createdBy: u.id, status: "open" } as never).returning();
  return { doc, u };
}

const fake = (view: unknown) =>
  ({ docView: view, doc: { id: 1, kind: "invoice", number: "INV-1", customerName: "A", customerEmail: null, customerPhone: null, billingAddress: null, issueDate: "2027-01-01", dueDate: "2027-01-01", orderId: null, notes: null, amountCents: 10000, subtotalCents: null, discountCents: 0, taxCents: 0, depositRequiredCents: 0, taxExempt: false, exemptCertNo: null }, lines: [{ id: 1, description: "Castle", qty: 2, unitCents: 5000, lineCents: 10000, detail: "Sunday", lineKind: "item" }], payments: [], credits: [], paidCents: 0, creditCents: 0, balanceCents: 10000, cancelled: false, status: "Unpaid" }) as never;

async function render(view: unknown) {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement } = await import("react");
  const Inv = (await import("@/components/InvoiceDocument")).default;
  return renderToStaticMarkup(createElement(Inv, { d: fake(view) }));
}

describe("document options", () => {
  it("every option starts empty (today) and is in Books Options", () => {
    for (const k of ["booksDocPriceQty", "booksDocDescriptions", "booksDocEventInfo", "booksDocSender", "booksDocCustomFields", "booksDocLanguage", "booksDocWordsApproved"]) {
      const o = BOOKS_OPTIONS.find((x) => x.key === k);
      expect(o, k).toBeTruthy();
      if (o!.choices) expect(o!.choices[0].value, k).toBe("");
    }
  });

  it("empty options: today's view; the invoice shows quantity, price and the line detail", async () => {
    const { doc } = await setup();
    expect(await docView(doc)).toEqual(TODAY_VIEW);
    const html = await render(undefined);
    expect(html).toContain("Sunday");
    expect(html).toContain(">2<");
    expect(html).not.toContain("data-invoice-doc-lines");
  });

  it("A435, A436: prices and quantities hidden, line details hidden", async () => {
    await set("booksDocPriceQty", "hidden");
    await set("booksDocDescriptions", "hidden");
    const [doc] = await db.select().from(schema.bookInvoices);
    const v = await docView(doc);
    expect(v.hidePriceQty).toBe(true);
    expect(v.hideDetails).toBe(true);
    const html = await render(v);
    expect(html).not.toContain("Sunday");
    expect(html).not.toContain(">2<");
    expect(html).toContain("$100.00");
    await set("booksDocPriceQty", "");
    await set("booksDocDescriptions", "");
  });

  it("A439, A440: draft words only after Abraham approves them", async () => {
    await set("booksDocEventInfo", "shown");
    await set("booksDocSender", "shown");
    const [doc] = await db.select().from(schema.bookInvoices);
    expect((await docView(doc)).topLines).toEqual([]);
    await set("booksDocWordsApproved", "event, sender");
    const v = await docView(doc);
    expect(v.topLines).toEqual(["Guests: 150", "Event: Birthday party", "Prepared by Sarah"]);
    expect(await render(v)).toContain("Prepared by Sarah");
  });

  it("A442: the Owner's lines on every document and a document's own lines", async () => {
    const [doc] = await db.select().from(schema.bookInvoices);
    await expect(saveDocFields(doc.id, "PO: 77", null)).rejects.toThrow(/off/);
    await set("booksDocCustomFields", "Permit number: 12345");
    await saveDocFields(doc.id, "PO: 77", null);
    expect((await docView(doc)).customLines).toEqual([{ label: "Permit number", value: "12345" }, { label: "PO", value: "77" }]);
    await expect(saveDocFields(doc.id, "no colon here", null)).rejects.toThrow(/Permit number: 12345/);
    expect(parseFieldLines("A: 1\nB: 2").lines).toHaveLength(2);
    const log = (await db.select().from(schema.auditLog)).filter((a) => a.action === "books.doc_fields_saved");
    expect(log).toHaveLength(1);
  });

  it("A444: Spanish only once approved; the business name and tagline stay", async () => {
    await set("booksDocLanguage", "es");
    const [doc] = await db.select().from(schema.bookInvoices);
    expect((await docView(doc)).lang).toBe("");
    await set("booksDocWordsApproved", "event, sender, es");
    const v = await docView(doc);
    expect(v.lang).toBe("es");
    expect(v.topLines[0]).toBe("Invitados: 150");
    const html = await render(v);
    expect(html).toContain("Factura");
    expect(html).toContain("Hup Up Attractions Inc.");
    expect(html).toContain("The Rental For All Your Occasions");
    expect(Object.keys(DOC_TRANSLATIONS.fr).sort()).toEqual(Object.keys(DOC_TRANSLATIONS.es).sort());
    // French: chosen but not approved shows English; approved shows French, the business name stays
    await set("booksDocLanguage", "fr");
    expect((await docView(doc)).lang).toBe("");
    await set("booksDocWordsApproved", "event, sender, es, fr");
    const f = await docView(doc);
    expect(f.lang).toBe("fr");
    const fhtml = await render(f);
    expect(fhtml).toContain("Facture");
    expect(fhtml).toContain("Facturer à");
    expect(fhtml).toContain("Hup Up Attractions Inc.");
    await set("booksDocLanguage", "");
    expect((await docView(doc)).lang).toBe("");
    expect(parseApproved("event, xx").error).toMatch(/Not known: xx/);
  });
});

describe("A72: named payment terms (draft words, group terms)", () => {
  it("off or not approved: nothing; shown and approved: Net N on invoices, Due on receipt at 0 days, never on a quote", async () => {
    const base = { id: 999999, orderId: null, createdBy: null };
    await set("booksDocLanguage", "");
    await set("booksDocWordsApproved", "");
    await set("booksDocNamedTerms", "shown");
    expect((await docView({ ...base, kind: "invoice", termsDays: 30 })).topLines).toEqual([]);
    await set("booksDocWordsApproved", "terms");
    expect((await docView({ ...base, kind: "invoice", termsDays: 30 })).topLines).toEqual(["Terms: Net 30"]);
    expect((await docView({ ...base, kind: "invoice", termsDays: 0 })).topLines).toEqual(["Terms: Due on receipt"]);
    expect((await docView({ ...base, kind: "quote", termsDays: 30 })).topLines).toEqual([]);
    await set("booksDocNamedTerms", "");
    expect((await docView({ ...base, kind: "invoice", termsDays: 30 })).topLines).toEqual([]);
    expect(parseApproved("terms, event").error).toBeNull();
  });
});
