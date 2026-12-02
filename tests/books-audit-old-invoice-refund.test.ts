import { describe, expect, it, vi } from "vitest";

/* Books audit Dec 2, 2026: the Invoices list shows the latest 200 plus every older invoice not paid in full. A refund
   on an invoice was counted as more money paid, so an old invoice paid and then partly refunded (money due again)
   dropped off the list. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { addEntry } from "@/lib/books";
import { createDoc, issueDoc, listDocs } from "@/lib/invoices";

const invoice = async (name: string) => {
  const d = await createDoc({ kind: "invoice", customerName: name, issueDate: "2027-04-01", lines: [{ description: "Bounce house", qty: 1, unitCents: 10_000 }], taxCents: 0 } as never, null);
  await issueDoc(d.id, null);
  return d.id;
};

describe("an old invoice paid and then partly refunded stays on the Invoices list", () => {
  it("shown with its balance due, past the latest 200", async () => {
    const refunded = await invoice("Old Refunded");
    const paidOnly = await invoice("Old Paid");
    for (const id of [refunded, paidOnly]) await addEntry({ entryDate: "2027-04-02", kind: "income", category: "Invoices", amountCents: 10_000, method: "cash", invoiceId: id } as never, null);
    await addEntry({ entryDate: "2027-04-03", kind: "refund", category: "Invoices", amountCents: 4_000, method: "cash", invoiceId: refunded } as never, null);
    for (let i = 0; i < 200; i++) await invoice(`Newer ${i}`);
    const list = await listDocs("invoice");
    const r = list.find((d) => d.id === refunded);
    expect(r).toBeTruthy();
    expect(r!.balanceCents).toBe(4_000);
    // one paid in full and never refunded is still left off once it is older than the latest 200
    expect(list.find((d) => d.id === paidOnly)).toBeUndefined();
  }, 60_000);
});
