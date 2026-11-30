import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 11:58 AM ET, B13: a payment on a booking's invoice refused for a missing date left its 15-second
   claim, so the corrected retry was told "pressed twice" and nothing was recorded. The form is checked first now. */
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

describe("B13: Record payment on a booking's invoice, date left empty, then corrected", () => {
  it("the corrected retry records the payment", async () => {
    const { docFromBooking, issueDoc } = await import("@/lib/invoices");
    const { payInvoiceAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const [cat] = await db.insert(schema.categories).values({ name: "Bounce B13", sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle B13", priceCents: 10000, quantity: 1 }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-03-12", pickupDate: "2027-03-13", subtotalCents: 10000, deliveryFeeCents: 0, taxCents: 0, totalCents: 10000, holdExpiresAt: new Date(Date.now() + 3600_000), deliveryAddress: "1 Main St, Monroe" }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
    const inv = await docFromBooking(o.id, "invoice", null);
    await issueDoc(inv.id, null);
    const press = (d: string) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ invoiceId: String(inv.id), amount: "100.00", date: d, method: "check" })) f.set(k, v);
      return payInvoiceAction(f).then(() => "ok", (e: { url?: string; message?: string }) => e.url ?? e.message);
    };
    const first = await press("");
    expect(String(first)).toMatch(/date/i);
    await press("2027-02-20");
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.paidCents).toBe(10000);
  });
});
