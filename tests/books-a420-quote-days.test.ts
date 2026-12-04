import { describe, expect, it, vi } from "vitest";

/* New plan A420 (Books Options "Quote Good For (Days)", empty = today): a quote made from a booking or by hand uses the
   quote's own days; an invoice keeps the payment terms. */
const h = vi.hoisted(() => ({ went: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), requireBooks: async () => ({ userId: null, role: "owner", name: "Owner" }) }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => void h.went.push(u) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }), headers: async () => new Headers() }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createDocAction, fromBookingAction } from "@/app/admin/(app)/bookkeeping/invoice-actions";
import { addDays } from "@/lib/dates";

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

describe("A420: quote good-for days", () => {
  it("from a booking: the quote uses its own days, the invoice the payment terms", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 15000, quantity: 3 }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-02-10", pickupDate: "2027-02-11", subtotalCents: 15000, totalCents: 15000 }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
    for (const kind of ["quote", "invoice"]) {
      const f = new FormData();
      f.set("orderId", String(1000 + o.id));
      f.set("kind", kind);
      f.set("termsDays", "5");
      f.set("quoteDays", "30");
      await fromBookingAction(f);
    }
    const docs = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.orderId, o.id));
    const q = docs.find((d) => d.kind === "quote")!;
    const i = docs.find((d) => d.kind === "invoice")!;
    expect(days(q.issueDate, q.dueDate)).toBe(30);
    expect(days(i.issueDate, i.dueDate)).toBe(5);
  });
  it("by hand: a quote with the field uses it; without it (option empty, today) the payment terms", async () => {
    const make = async (quoteDays: string | null) => {
      const f = new FormData();
      f.set("kind", "quote");
      f.set("customerName", "Kehilla School");
      f.set("issueDate", "2026-12-04");
      f.set("termsDays", "10");
      if (quoteDays) f.set("quoteDays", quoteDays);
      f.set("desc0", "Castle");
      f.set("qty0", "1");
      f.set("unit0", "150");
      await createDocAction(f);
      return (await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.customerName, "Kehilla School"))).sort((a, b) => b.id - a.id)[0];
    };
    expect((await make("45")).dueDate).toBe(addDays("2026-12-04", 45));
    expect((await make(null)).dueDate).toBe(addDays("2026-12-04", 10));
  });
});
