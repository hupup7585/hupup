import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-4.2-7 (Website-First p.5: private staff notes, Dec 3, 2026): an order's notes are staff only. The
   Admin label says "Private Notes (Staff Only)", and the customer's invoice never carries them. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { docDetail, docFromBooking } from "@/lib/invoices";

const SECRET_NOTE = "PRIVATE-staff-note-7Q";
let orderId = 0;

beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "Notes Test", phone: "+18455550655" }).returning();
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping balloons" }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 15000, quantity: 5 }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: c.id, eventDate: "2027-03-09", pickupDate: "2027-03-10", subtotalCents: 15000, deliveryFeeCents: 1000, taxPercent: "8.125", taxCents: 1300, totalCents: 17300, notes: SECRET_NOTE }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
  orderId = o.id;
});

describe("private staff notes stay private (WF-4.2-7)", () => {
  it("the customer's invoice never includes the order's notes", async () => {
    const doc = await docFromBooking(orderId, "invoice", 1);
    const detail = await docDetail((doc as { id: number }).id);
    expect(JSON.stringify(detail)).not.toContain(SECRET_NOTE);
  });
  it("the Admin field is labelled Private Notes (Staff Only)", () => {
    expect(readFileSync("src/app/admin/(app)/orders/[id]/OrderActions.tsx", "utf8")).toContain("Private Notes (Staff Only)");
  });
});
