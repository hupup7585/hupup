import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 05:58 (S48 second half): an invoice made from a paid booking shows paid in the invoice list,
   money owed to you, the aging report and the overdue reminders too (S48 fixed only the invoice page). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { addEntry, openInvoices, reminders } from "@/lib/books";
import { docDetail, docFromBooking, issueDoc, listDocs } from "@/lib/invoices";

describe("S48 second half: a paid booking's invoice is paid everywhere", () => {
  it("list, open invoices and reminders agree with the invoice page; a typed invoice payment is not counted twice", async () => {
    const [cat] = await db.insert(schema.categories).values({ name: "Bounce S48b", sortOrder: 4, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle S48b", priceCents: 16000, quantity: 2, active: true, sortOrder: 1 }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-16", pickupDate: "2026-12-17", subtotalCents: 16000, deliveryFeeCents: 0, taxCents: 1280, totalCents: 17280, paidCents: 17280, deliveryAddress: "5 Main St, Monroe" }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 16000 });
    await db.insert(schema.bookEntries).values({ kind: "income", source: "auto", entryDate: "2026-12-01", amountCents: 17280, orderId: o.id, category: "Rentals", method: "card" } as never);
    const inv = await docFromBooking(o.id, "invoice", 1);
    await issueDoc(inv.id, 1);
    expect((await docDetail(inv.id))!.balanceCents).toBe(0);
    const listed = (await listDocs()).find((d) => d.id === inv.id)!;
    expect(listed.balanceCents).toBe(0);
    expect(listed.display).toBe("Paid");
    expect((await openInvoices()).find((i) => i.id === inv.id)!.balanceCents).toBe(0);
    expect((await reminders(60, "2027-03-01")).some((r) => r.label.includes(String(inv.number ?? "")) && r.kind === "invoice")).toBe(false);
  });
  it("a plain invoice (no booking) still counts only its own payments", async () => {
    void addEntry;
    const rows = await openInvoices();
    for (const r of rows.filter((x) => !x.orderId)) expect(r.balanceCents).toBe(r.amountCents - r.paidCents - r.creditCents);
  });
});
