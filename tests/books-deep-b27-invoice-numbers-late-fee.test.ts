import { describe, expect, it, vi } from "vitest";

/* Books deep check B-27 (Dec 3, 2026): invoice number prefixes and the year (defaults = today's INV-1001); two invoices
   at the same moment both save with different numbers; a late fee only when pressed, as a draft invoice, once; the
   statement email stays a draft. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as I from "@/lib/invoices";
import { saveSetting } from "@/lib/settings";

const doc = (o: Partial<I.NewDoc> = {}) => I.createDoc({ kind: "invoice", customerName: "Monroe School", issueDate: "2027-03-01", termsDays: 0, lines: [{ description: "Bounce house", qty: 1, unitCents: 20_000 }], ...o }, null);

describe("invoice numbers", () => {
  it("defaults are today's; two at the same moment get different numbers", async () => {
    expect((await doc({ issue: true })).number).toBe("INV-1001");
    const [a, b] = await Promise.all([doc({ issue: true }), doc({ issue: true })]);
    expect(new Set([a.number, b.number])).toEqual(new Set(["INV-1002", "INV-1003"]));
    expect((await doc({ kind: "quote", issue: true })).number).toBe("Q-1001");
  });

  it("the Owner's prefix and the year; old numbers stay", async () => {
    expect(I.parsePrefixes("Invoice: hup")).toMatchObject({ invoice: "HUP", quote: "Q", credit_note: "CN" });
    expect(I.parsePrefixes("Invoice: Q")).toBeNull();
    await saveSetting("booksInvoicePrefixes", "Invoice: HUP");
    await saveSetting("booksInvoiceYear", "year");
    expect((await doc({ issue: true })).number).toBe("HUP-2027-0001");
    expect((await doc({ issue: true })).number).toBe("HUP-2027-0002");
    expect((await doc({ issue: true, issueDate: "2028-01-02" })).number).toBe("HUP-2028-0001");
    await saveSetting("booksInvoicePrefixes", "");
    await saveSetting("booksInvoiceYear", "");
    expect((await doc({ issue: true })).number).toBe("INV-1004");
  });
});

describe("late fee", () => {
  it("off: refused; on: only past the days, as one draft invoice per overdue invoice", async () => {
    const inv = await doc({ issue: true, issueDate: "2027-01-01" });
    await expect(I.addLateFee(inv.id, null, "2027-03-01")).rejects.toThrow("Late fees are off");
    expect(I.parseLateFee("25.00 after 30 days")).toEqual({ cents: 2500, days: 30 });
    expect(I.parseLateFee("1.5% after 30 days")).toEqual({ percent: 1.5, days: 30 });
    expect(I.parseLateFee("lots")).toBeNull();
    await saveSetting("booksLateFee", "1.5% after 30 days");
    await expect(I.addLateFee(inv.id, null, "2027-01-20")).rejects.toThrow("30 days after the due date");
    const fee = await I.addLateFee(inv.id, null, "2027-03-01");
    expect(fee).toMatchObject({ kind: "invoice", status: "draft", amountCents: 300, customerName: "Monroe School", notes: `Late fee on ${inv.number}` });
    await expect(I.addLateFee(inv.id, null, "2027-03-02")).rejects.toThrow("already added");
    const [orig] = await db.select().from(schema.bookInvoices).where((await import("drizzle-orm")).eq(schema.bookInvoices.id, inv.id));
    expect(orig.amountCents).toBe(20_000);
  });

  it("the statement email is a draft (nothing sent)", () => {
    expect(I.STATEMENT_EMAIL_APPROVED).toBe(false);
    expect(I.STATEMENT_EMAIL_DRAFT.body("Monroe School", "$200", "(link)")).toContain("The balance due is $200.");
  });
});
