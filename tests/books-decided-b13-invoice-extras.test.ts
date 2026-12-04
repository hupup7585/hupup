import { describe, expect, it, vi } from "vitest";

/* Decided item B13 (invoice design, final Nov 30, 2026): no street address, no terms line, no footer (kept as the
   default). The alternatives: a street line and a footer the Owner types; the terms line only once approved. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { saveSetting } from "@/lib/settings";
import { createDoc, docDetail, invoiceExtras, INVOICE_TERMS_LINE_DRAFT } from "@/lib/invoices";
import InvoiceDocument from "@/components/InvoiceDocument";

const page = async () => {
  const d = await createDoc({ kind: "invoice", customerName: "Extras Family", issueDate: "2027-02-01", termsDays: 0, lines: [{ description: "Rental", qty: 1, unitCents: 5000 }] } as never, null);
  return renderToStaticMarkup(createElement(InvoiceDocument, { d: (await docDetail(d.id))! }));
};

describe("invoice extras", () => {
  it("decided: none", async () => {
    expect(await invoiceExtras()).toEqual({ street: "", terms: "", footer: "" });
    const html = await page();
    for (const k of ["data-invoice-street", "data-invoice-terms-line", "data-invoice-footer"]) expect(html).not.toContain(k);
  });
  it("the Owner's street line and footer show; the terms line only once approved", async () => {
    await saveSetting("booksInvoiceStreet", "1 Main Street, Monroe, NY 10950");
    await saveSetting("booksInvoiceFooter", "Thank you for your business.");
    await saveSetting("booksInvoiceTermsLine", "show");
    const html = await page();
    expect(html).toContain("1 Main Street, Monroe, NY 10950");
    expect(html).toContain("Thank you for your business.");
    expect(html).not.toContain("data-invoice-terms-line");
    expect((await invoiceExtras(true)).terms).toBe(INVOICE_TERMS_LINE_DRAFT);
    // Books audit Dec 4: Abraham approves it in Admin (Books Options, Document Words Approved: termsline)
    expect((await invoiceExtras()).terms).toBe("");
    await saveSetting("booksDocWordsApproved" as never, "termsline" as never);
    expect((await invoiceExtras()).terms).toBe(INVOICE_TERMS_LINE_DRAFT);
    expect(await page()).toContain("data-invoice-terms-line");
    await saveSetting("booksDocWordsApproved" as never, "" as never);
  });
});
