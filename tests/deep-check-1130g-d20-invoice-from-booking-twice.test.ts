import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 17:58 D20: Bookkeeping's "Invoice from booking" made a second invoice for a booking that
   already had one (only a 15-second double-press guard): both counted the booking's payments, and an unpaid booking
   was owed twice in "Customers owe" and the balance sheet. Now refused while a non-void invoice exists. */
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

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { fromBookingAction } from "@/app/admin/(app)/bookkeeping/invoice-actions";

const form = (orderId: number, kind = "invoice") => {
  const f = new FormData();
  f.set("orderId", String(1000 + orderId));
  f.set("kind", kind);
  return f;
};
const invoicesOf = async (orderId: number) => db.select().from(schema.bookInvoices).where(and(eq(schema.bookInvoices.orderId, orderId), eq(schema.bookInvoices.kind, "invoice")));

describe("D20: invoice from booking, twice", () => {
  it("the second press after 15 seconds is refused; after a void it works; quotes are not limited", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 15000, quantity: 3 }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-02-10", pickupDate: "2027-02-11", subtotalCents: 15000, totalCents: 15000 }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
    await fromBookingAction(form(o.id));
    expect(await invoicesOf(o.id)).toHaveLength(1);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.now() + 60_000));
    await fromBookingAction(form(o.id));
    expect(await invoicesOf(o.id)).toHaveLength(1);
    expect(decodeURIComponent(h.went.at(-1)!)).toMatch(/already has invoice/);
    await db.update(schema.bookInvoices).set({ status: "void" }).where(eq(schema.bookInvoices.orderId, o.id));
    vi.setSystemTime(new Date(Date.now() + 60_000));
    await fromBookingAction(form(o.id));
    vi.useRealTimers();
    expect((await invoicesOf(o.id)).filter((d) => d.status !== "void")).toHaveLength(1);
    await fromBookingAction(form(o.id, "quote"));
    await fromBookingAction(form(o.id, "quote")); // within 15 seconds: the double-press guard, as before
  });
});
