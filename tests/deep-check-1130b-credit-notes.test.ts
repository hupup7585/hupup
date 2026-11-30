import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 11:58 AM ET, B4: two draft credit notes could each pass the "not more than the invoice" check
   and both be issued, crediting more than the invoice; a draft credit could be issued after its invoice was voided.
   Now issuing re-checks under a lock, and a draft is issued once. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createDoc, issueDoc } from "@/lib/invoices";

const credit = (rel: number, cents: number) => createDoc({ kind: "credit_note", customerName: "Cheder", issueDate: "2026-11-30", relatedInvoiceId: rel, lines: [{ description: "Credit", qty: 1, unitCents: cents }] }, 1);

describe("deep check 11:58 B4: credit notes", () => {
  it("two $80 drafts on a $100 invoice: the second is refused when issued", async () => {
    const inv = await createDoc({ kind: "invoice", customerName: "Cheder", issueDate: "2026-11-30", lines: [{ description: "Laser tag", qty: 1, unitCents: 10000 }], issue: true }, 1);
    const a = await credit(inv.id, 8000);
    const b = await credit(inv.id, 8000);
    await issueDoc(a.id, 1);
    await expect(issueDoc(b.id, 1)).rejects.toThrow(/more than the invoice/);
    expect((await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, b.id)))[0].status).toBe("draft");
  });

  it("a draft credit on a voided invoice cannot be issued; a draft is issued once", async () => {
    const inv = await createDoc({ kind: "invoice", customerName: "Shul", issueDate: "2026-11-30", lines: [{ description: "Bouncer", qty: 1, unitCents: 10000 }], issue: true }, 1);
    const c = await credit(inv.id, 2000);
    await db.update(schema.bookInvoices).set({ status: "void" }).where(eq(schema.bookInvoices.id, inv.id));
    await expect(issueDoc(c.id, 1)).rejects.toThrow(/issued invoice/);
    await db.update(schema.bookInvoices).set({ status: "open" }).where(eq(schema.bookInvoices.id, inv.id));
    const r = await Promise.allSettled([issueDoc(c.id, 1), issueDoc(c.id, 1)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });
});
