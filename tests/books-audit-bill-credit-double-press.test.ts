import { describe, expect, it, vi } from "vitest";

/* Books audit Dec 3, 2026: pressing Add Credit twice must not take the same supplier credit off a bill twice. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
const me = { userId: null as number | null, role: "owner", name: "Owner", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => me, requireOwner: async () => me, requireStaff: async () => me }));
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), requireBooks: async () => me, canWriteBooks: async () => true }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { openBills } from "@/lib/books";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const said = async (p: Promise<unknown>) => {
  try {
    await p;
    return "";
  } catch (e) {
    return String((e as Error).message);
  }
};

describe("supplier credit double press", () => {
  it("the second press within 15 seconds is refused; a refused credit does not block a corrected one", async () => {
    await saveSetting("booksSupplierCredits", "on");
    await saveSetting("booksOptionsAccountantOk", "booksSupplierCredits");
    const [b] = await db.insert(schema.bookBills).values({ vendor: "Tent Co", amountCents: 50000, billDate: "2026-11-20", dueDate: "2026-12-20" }).returning();
    const A = await import("@/app/admin/(app)/bookkeeping/actions");
    const tooMuch = await said(A.addBillCreditAction(form({ billId: String(b.id), amount: "900.00", date: "2026-12-01", note: "" })));
    expect(tooMuch).toMatch(/more than/);
    await said(A.addBillCreditAction(form({ billId: String(b.id), amount: "25.00", date: "2026-12-01", note: "Panel" })));
    const second = await said(A.addBillCreditAction(form({ billId: String(b.id), amount: "25.00", date: "2026-12-01", note: "Panel" })));
    expect(second).toMatch(/pressed twice/);
    expect((await openBills()).find((x) => x.id === b.id)!.balanceCents).toBe(47500);
  });
});
