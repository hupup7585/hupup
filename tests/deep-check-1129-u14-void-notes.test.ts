import { describe, expect, it, vi } from "vitest";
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
import * as B from "@/lib/books";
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
   and the P&L showed negative income); automatic entries are unchanged. */
/* Deep check Nov 29, 2026 05:58 U14: voiding an invoice or a bill keeps its earlier notes under the VOID line. */
describe("U14: void keeps the notes", () => {
  it("invoice and bill", async () => {
    const [i] = await db.insert(schema.bookInvoices).values({ customerName: "Notes Co", issueDate: "2026-06-01", dueDate: "2026-06-30", amountCents: 5000, status: "open", kind: "invoice", notes: "Hall on Bakertown Rd" }).returning();
    await act(A.voidInvoiceAction(form({ id: String(i.id), reason: "typed twice" })));
    const [vi2] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, i.id));
    expect(vi2.status).toBe("void");
    expect(vi2.notes).toBe("VOID: typed twice\nHall on Bakertown Rd");
    const [b] = await db.insert(schema.bookBills).values({ vendor: "Gas Co", billDate: "2026-06-01", dueDate: "2026-06-30", amountCents: 5000, status: "open" }).returning();
    await act(A.voidBillAction(form({ id: String(b.id), reason: "wrong vendor" })));
    const [vb] = await db.select().from(schema.bookBills).where(eq(schema.bookBills.id, b.id));
    expect(vb.notes).toBe("VOID: wrong vendor");
  });
});
