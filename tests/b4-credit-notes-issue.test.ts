import { describe, expect, it, vi } from "vitest";

/*
 * Deep check Nov 30, 11:58, B4 (Admin / Bookkeeping; claimed by the Admin session): the "not more than the invoice" check
 * ran only when a credit note was made and counted issued credits only. A $100 invoice, two $80 draft credit notes, both
 * issued: $160 credited. Issuing now checks again under a lock on the invoice.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { creditsFor } from "@/lib/books";
import { createDoc, issueDoc } from "@/lib/invoices";

const invoice = () => createDoc({ kind: "invoice", customerName: "Credit School", issueDate: "2026-11-25", lines: [{ description: "Bouncer", qty: 1, unitCents: 10000 }], issue: true } as never, 1);
const credit = (rel: number, cents: number) => createDoc({ kind: "credit_note", relatedInvoiceId: rel, customerName: "Credit School", issueDate: "2026-11-26", lines: [{ description: "Credit", qty: 1, unitCents: cents }] } as never, 1);
const idOf = (d: unknown) => (d as { id: number }).id;

describe("B4: credit notes never credit more than the invoice", () => {
  it("two $80 drafts on a $100 invoice: the first issues, the second is refused with a plain reason", async () => {
    const inv = idOf(await invoice());
    const [amt] = await db.select({ a: schema.bookInvoices.amountCents }).from(schema.bookInvoices).where(eq(schema.bookInvoices.id, inv));
    const c1 = idOf(await credit(inv, 8000));
    const c2 = idOf(await credit(inv, 8000));
    await issueDoc(c1, 1);
    await expect(issueDoc(c2, 1)).rejects.toThrow(/would credit more than the invoice total/);
    expect((await creditsFor([inv])).get(inv)).toBeLessThanOrEqual(amt.a);
    const [still] = await db.select({ s: schema.bookInvoices.status }).from(schema.bookInvoices).where(eq(schema.bookInvoices.id, c2));
    expect(still.s).toBe("draft");
  });

  it("two drafts issued at the same moment: only one goes through", async () => {
    const inv = idOf(await invoice());
    const c1 = idOf(await credit(inv, 8000));
    const c2 = idOf(await credit(inv, 8000));
    const r = await Promise.allSettled([issueDoc(c1, 1), issueDoc(c2, 1)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });

  it("credits that fit together both issue", async () => {
    const inv = idOf(await invoice());
    const c1 = idOf(await credit(inv, 4000));
    const c2 = idOf(await credit(inv, 6000));
    await issueDoc(c1, 1);
    await issueDoc(c2, 1);
    expect((await creditsFor([inv])).get(inv)).toBe(10000);
  });
});
