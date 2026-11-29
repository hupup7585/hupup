import { describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 3:00 AM, T6: the Bookkeeping forms ask for the booking number ("for example 1234"),
   which is the order id plus 1000. It was saved as the database id, so "1001" (id 1) was linked to order 1001: shown as
   booking 2001, and with 1,000+ orders attached to a real but wrong booking (its invoice "Paid" and refunds). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), requireBooks: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { url: u }); } }));

import { desc } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addEntryAction } from "@/app/admin/(app)/bookkeeping/actions";

describe("deep check Nov 29 T6: Bookkeeping booking number", () => {
  it("a cash payment typed for booking 1001 is saved on order id 1", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-03-01", pickupDate: "2027-03-02", totalCents: 5000 }).returning();
    const f = new FormData();
    for (const [k, v] of Object.entries({ tab: "income", kind: "income", amount: "50.00", date: "2027-02-20", method: "cash", orderId: String(1000 + o.id) })) f.set(k, v);
    const r = await addEntryAction(f).catch((e: { url?: string }) => e.url);
    expect(String(r)).toContain("msg=");
    const [e] = await db.select().from(schema.bookEntries).orderBy(desc(schema.bookEntries.id)).limit(1);
    expect(e.orderId).toBe(o.id);
  });
});
