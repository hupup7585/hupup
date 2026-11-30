import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 15:00 C17: voiding an invoice left its issued credit note open, so the customer statement ended at
   -$30 (a credit nobody owes). The credit notes are voided first now. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createDoc, statement } from "@/lib/invoices";
import * as A from "@/app/admin/(app)/bookkeeping/actions";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const act = async (p: Promise<unknown>) => {
  try {
    await p;
    return "";
  } catch (e) {
    return String((e as Error).message);
  }
};

describe("C17: an invoice with a credit note is not voided on its own", () => {
  it("refused until its credit note is voided; then the statement ends at $0", async () => {
    const inv = await createDoc({ kind: "invoice", customerName: "Acme School", issueDate: "2026-11-20", lines: [{ description: "Bouncer", qty: 1, unitCents: 10000 }], issue: true } as never, 1);
    const cn = await createDoc({ kind: "credit_note", relatedInvoiceId: inv.id, customerName: "Acme School", issueDate: "2026-11-21", lines: [{ description: "Credit", qty: 1, unitCents: 3000 }], issue: true } as never, 1);
    await act(A.voidInvoiceAction(form({ id: String(inv.id), reason: "wrong customer" })));
    expect((await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, inv.id)))[0].status).not.toBe("void");
    await act(A.voidInvoiceAction(form({ id: String(cn.id), reason: "with its invoice" })));
    await act(A.voidInvoiceAction(form({ id: String(inv.id), reason: "wrong customer" })));
    expect((await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, inv.id)))[0].status).toBe("void");
    const st = await statement("Acme School");
    expect(st.at(-1)?.balanceCents ?? 0).toBe(0);
  });
});
