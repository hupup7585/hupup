import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 03:00 Z2: "Record payment" pressed twice on an invoice made from a booking recorded the booking's
   payment twice ($200 paid on a $100 booking, a second income and a refund-due email). The second press within 15
   seconds is refused, as on the order page (M54). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), requireBooks: async () => ({ userId: null, role: "owner" }) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { url: u }); } }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

describe("Z2: Record payment on a booking's invoice, pressed twice", () => {
  it("the booking is paid once and Books has one income", async () => {
    const { docFromBooking, issueDoc } = await import("@/lib/invoices");
    const { payInvoiceAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const [cat] = await db.insert(schema.categories).values({ name: "Bounce Z2", sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle Z2", priceCents: 10000, quantity: 1 }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-03-10", pickupDate: "2027-03-11", subtotalCents: 10000, deliveryFeeCents: 0, taxCents: 0, totalCents: 10000, holdExpiresAt: new Date(Date.now() + 3600_000), deliveryAddress: "1 Main St, Monroe" }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
    const inv = await docFromBooking(o.id, "invoice", null);
    await issueDoc(inv.id, null);
    const press = () => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ invoiceId: String(inv.id), amount: "100.00", date: "2027-02-20", method: "check", checkNo: "77" })) f.set(k, v);
      return payInvoiceAction(f).catch((e: { url?: string }) => e.url);
    };
    await Promise.all([press(), press()]);
    await press();
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.paidCents).toBe(10000);
    const entries = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, o.id));
    expect(entries.filter((e) => e.kind === "income")).toHaveLength(1);
  });
});
