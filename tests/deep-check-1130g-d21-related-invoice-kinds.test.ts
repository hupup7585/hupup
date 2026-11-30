import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 17:58 D21: the New document form's "Credit note for invoice" choice was saved on any kind: a
   quote saved with it showed "Accepted" and could not be turned into an invoice. Only a credit note keeps it. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { createDoc } from "@/lib/invoices";

describe("D21 'for invoice' on a quote", () => {
  it("a quote and an invoice never keep a related invoice; a credit note does", async () => {
    const inv = (await createDoc({ kind: "invoice", customerName: "Leah", issueDate: "2027-01-20", lines: [{ description: "Bouncer", qty: 1, unitCents: 20000 }], issue: true } as never, null)) as { id: number };
    const q = (await createDoc({ kind: "quote", customerName: "Leah", issueDate: "2027-01-20", lines: [{ description: "Bouncer", qty: 1, unitCents: 20000 }], relatedInvoiceId: inv.id, issue: true } as never, null)) as { id: number; relatedInvoiceId: number | null };
    expect(q.relatedInvoiceId).toBeNull();
    const i2 = (await createDoc({ kind: "invoice", customerName: "Leah", issueDate: "2027-01-20", lines: [{ description: "Bouncer", qty: 1, unitCents: 20000 }], relatedInvoiceId: inv.id } as never, null)) as { relatedInvoiceId: number | null };
    expect(i2.relatedInvoiceId).toBeNull();
    const cn = (await createDoc({ kind: "credit_note", customerName: "Leah", issueDate: "2027-01-20", lines: [{ description: "Refund", qty: 1, unitCents: 5000 }], relatedInvoiceId: inv.id } as never, null)) as { relatedInvoiceId: number | null };
    expect(cn.relatedInvoiceId).toBe(inv.id);
  });
});
