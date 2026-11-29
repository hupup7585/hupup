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

/* Deep check Nov 29, 2026 05:58 U13: an invoice payment typed with more tax than the payment is refused (it was saved,
   and the P&L showed negative income); automatic entries are unchanged. */
describe("U13: tax never above the amount", () => {
  it("invoice payment with tax 150.00 on 100.00 is refused, 8.00 is saved", async () => {
    const [i] = await db.insert(schema.bookInvoices).values({ customerName: "Tax Co", issueDate: "2026-06-01", dueDate: "2026-06-30", amountCents: 20000, status: "open", kind: "invoice" }).returning();
    const before = (await db.select().from(schema.bookEntries)).length;
    expect(await act(A.payInvoiceAction(form({ invoiceId: String(i.id), date: "2026-06-07", amount: "100.00", tax: "150.00", method: "cash" })))).toMatch(/can't add up to more than the amount/);
    expect((await db.select().from(schema.bookEntries)).length).toBe(before);
    await act(A.payInvoiceAction(form({ invoiceId: String(i.id), date: "2026-06-07", amount: "100.00", tax: "8.00", method: "cash" })));
    expect((await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.invoiceId, i.id)))).toHaveLength(1);
  });
});
