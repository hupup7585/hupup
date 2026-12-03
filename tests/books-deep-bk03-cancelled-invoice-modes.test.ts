import { describe, expect, it, vi } from "vitest";

/* Books deep check BK-03 (Dec 3, 2026): a cancelled booking's invoice under each choice (unpaid, partly paid, fully
   paid), with the invoice list, the invoice page and the customer statement agreeing, and money owed to you never
   below zero. As today until Abraham approves the words. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { openInvoices, recordBookingPayment } from "@/lib/books";
import { saveSetting } from "@/lib/settings";
import { docDetail, docFromBooking, issueDoc, listDocs, statement } from "@/lib/invoices";

let n = 0;
async function cancelled(paid: number) {
  n++;
  const name = `Family ${n}`;
  const [c] = await db.insert(schema.customers).values({ name, phone: `84555502${String(n).padStart(2, "0")}` }).returning();
  const [cat] = await db.insert(schema.categories).values({ name: `Cat ${n}`, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: `Item ${n}`, priceCents: 10000, quantity: 5, active: true, sortOrder: 1 }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: "2027-05-02", pickupDate: "2027-05-03", subtotalCents: 10000, deliveryFeeCents: 0, taxCents: 0, totalCents: 10000, deliveryAddress: "5 Main St, Monroe" } as never).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
  const inv = await docFromBooking(o.id, "invoice", null);
  const [d] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, inv.id));
  if (d.status === "draft") await issueDoc(inv.id, null);
  if (paid) await recordBookingPayment(o.id, paid, "cash", `cash-${o.id}`, "2027-04-01");
  await db.update(schema.orders).set({ status: "CANCELLED" }).where(eq(schema.orders.id, o.id));
  return { id: inv.id, name: d.customerName };
}

async function views(id: number, name: string, approved = true) {
  const page = (await docDetail(id, approved))!;
  const list = (await listDocs("invoice", approved)).find((d) => d.id === id)!;
  const owed = (await openInvoices()).find((i) => i.id === id);
  const st = await statement(name, approved);
  return { page: page.balanceCents, list: list.balanceCents, owed: owed?.balanceCents ?? 0, statement: st.at(-1)?.balanceCents ?? 0, credit: page.creditNoteCents, refund: page.refundDueCents, mode: page.cancelledMode };
}

const expected = {
  nothingOwed: { 0: [0, 0, 0], 4000: [0, 0, 0], 10000: [0, 0, 0] },
  voidCredit: { 0: [0, 0, 0], 4000: [0, 4000, 0], 10000: [0, 10000, 0] },
  refundDue: { 0: [0, 0, 0], 4000: [-4000, 0, 4000], 10000: [-10000, 0, 10000] },
} as const;

describe("a cancelled booking's invoice, per choice", () => {
  for (const mode of ["nothingOwed", "voidCredit", "refundDue"] as const) {
    for (const paid of [0, 4000, 10000] as const) {
      it(`${mode}, paid ${paid}`, async () => {
        await saveSetting("invoiceCancelledBooking", mode);
        const { id, name } = await cancelled(paid);
        const v = await views(id, name);
        const [bal, credit, refund] = expected[mode][paid];
        expect(v).toMatchObject({ page: bal, list: bal, statement: bal, credit, refund, mode });
        // money owed to you: never below zero, the same for every choice
        expect(v.owed).toBe(Math.max(0, bal));
      });
    }
  }

  it("as today (and every choice before approval): the page keeps its balance", async () => {
    await saveSetting("invoiceCancelledBooking", "refundDue");
    const { id, name } = await cancelled(4000);
    expect((await views(id, name, false)).page).toBe(6000);
    await saveSetting("invoiceCancelledBooking", "asToday");
    const v = await views(id, name, true);
    expect(v).toMatchObject({ page: 6000, mode: null, credit: 0, refund: 0 });
  });
});
