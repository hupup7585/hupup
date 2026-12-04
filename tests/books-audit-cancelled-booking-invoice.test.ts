import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Books audit Dec 2, 2026: a cancelled booking's invoice (cancelling does not void it) was shown on Bookkeeping >
   Invoices with its whole total due and a Save payment form, while money owed to you, the aging report and the
   reminders (B43) say nothing more is owed. The list now follows the same rule (invoiceOwed). The customer's invoice
   page keeps its own balance and badge: what it should say for a cancelled booking is Abraham's open question. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { invoiceOwed, openInvoices } from "@/lib/books";
import { docDetail, docFromBooking, issueDoc, listDocs } from "@/lib/invoices";

async function bookingInvoice(status: string) {
  const [cat] = await db.insert(schema.categories).values({ name: `Cat ${status}`, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: `Item ${status}`, priceCents: 10000, quantity: 5, active: true, sortOrder: 1 }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2027-05-02", pickupDate: "2027-05-03", subtotalCents: 10000, deliveryFeeCents: 0, taxCents: 0, totalCents: 10000, deliveryAddress: "5 Main St, Monroe" } as never).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
  const inv = await docFromBooking(o.id, "invoice", null);
  const [d] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, inv.id));
  if (d.status === "draft") await issueDoc(inv.id, null);
  if (status !== "CONFIRMED") await db.update(schema.orders).set({ status: status as never }).where(eq(schema.orders.id, o.id));
  return inv.id;
}

describe("the one rule (B43)", () => {
  it("no booking: the invoice total; a booking: never more than it costs now; cancelled: nothing more", () => {
    expect(invoiceOwed(10000, 0, 0)).toBe(10000);
    expect(invoiceOwed(10000, 0, 0, { status: "CONFIRMED", total: 8000, sub: 8000 })).toBe(8000);
    expect(invoiceOwed(10000, 0, 0, { status: "CANCELLED", total: 10000, sub: 10000 })).toBe(0);
    expect(invoiceOwed(10000, 3000, 0, { status: "CANCELLED", total: 10000, sub: 10000 })).toBe(3000);
  });
});

describe("Bookkeeping > Invoices", () => {
  it("a cancelled booking's invoice owes nothing, the same as money owed to you", async () => {
    const id = await bookingInvoice("CANCELLED");
    const row = (await listDocs("invoice")).find((d) => d.id === id)!;
    expect(row.balanceCents).toBe(0);
    const owed = (await openInvoices()).find((i) => i.id === id)!;
    expect(owed.balanceCents).toBe(row.balanceCents);
  });
  it("a booking that is not cancelled still owes its total (as before)", async () => {
    const id = await bookingInvoice("CONFIRMED");
    expect((await listDocs("invoice")).find((d) => d.id === id)!.balanceCents).toBe(10000);
  });
  it("the customer's invoice page is unchanged (the open question)", async () => {
    const id = await bookingInvoice("CANCELLED");
    expect((await docDetail(id))!.balanceCents).toBe(10000);
  });
  it("the list's Save payment form shows only with a balance due", () => {
    const page = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    expect(page).toContain('d.kind === "invoice" && d.status === "open" && d.balanceCents > 0 ? (');
  });
});

describe("parked: the customer's invoice for a cancelled booking (Abraham's open question)", () => {
  it("starts as today and is a draft: nothing changes even with 'nothing more owed' picked", async () => {
    const { CANCELLED_INVOICE_APPROVED, cancelledInvoiceZero } = await import("@/lib/invoices");
    const { SETTING_DEFAULTS, saveSetting } = await import("@/lib/settings");
    expect(SETTING_DEFAULTS.invoiceCancelledBooking).toBe("asToday");
    expect(CANCELLED_INVOICE_APPROVED).toBe(false);
    expect(cancelledInvoiceZero("nothingOwed")).toBe(false);
    await saveSetting("invoiceCancelledBooking", "nothingOwed");
    const id = await bookingInvoice("CANCELLED");
    const d = (await docDetail(id))!;
    expect(d.balanceCents).toBe(10000);
    expect(d.cancelled).toBe(false);
    await saveSetting("invoiceCancelledBooking", "asToday");
  });
  it("once approved, 'nothing more owed' applies and 'as today' never does", async () => {
    const { cancelledInvoiceZero } = await import("@/lib/invoices");
    expect(cancelledInvoiceZero("nothingOwed", true)).toBe(true);
    expect(cancelledInvoiceZero("asToday", true)).toBe(false);
  });
  it("the invoice shows the grey badge only for a cancelled booking; Admin card is Owner only and says draft", () => {
    const doc = readFileSync("src/components/InvoiceDocument.tsx", "utf8");
    expect(doc).toContain('doc.kind === "invoice" && d.cancelled ? (');
    const page = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    const card = page.slice(page.indexOf("async function CancelledInvoice"), page.indexOf("async function SettingsTab"));
    expect(card).toContain('me?.role !== "owner"');
    expect(card).toContain("data-cancelled-invoice-draft");
    const actions = readFileSync("src/app/admin/(app)/bookkeeping/actions.ts", "utf8");
    const save = actions.slice(actions.indexOf("export async function saveCancelledInvoiceAction"), actions.indexOf("export async function saveRefundSwitchesAction"));
    expect(save).toContain('me?.role !== "owner"');
    expect(save).toContain("bookAudit(");
  });
});

describe("parked: the customer statement follows the same choice", () => {
  async function named(name: string, status: string) {
    const id = await bookingInvoice(status);
    await db.update(schema.bookInvoices).set({ customerName: name }).where(eq(schema.bookInvoices.id, id));
    return id;
  }
  it("today (draft, or 'as today'): a cancelled booking's invoice shows its whole total on the statement", async () => {
    const { statement } = await import("@/lib/invoices");
    const { saveSetting } = await import("@/lib/settings");
    await named("Stmt Cancelled", "CANCELLED");
    await saveSetting("invoiceCancelledBooking", "nothingOwed");
    expect((await statement("Stmt Cancelled")).at(-1)!.balanceCents).toBe(10000);
    await saveSetting("invoiceCancelledBooking", "asToday");
    expect((await statement("Stmt Cancelled", true)).at(-1)!.balanceCents).toBe(10000);
  });
  it("once approved with 'nothing more owed': nothing due, the same as the invoice page; a booking not cancelled is unchanged", async () => {
    const { statement } = await import("@/lib/invoices");
    const { saveSetting } = await import("@/lib/settings");
    await named("Stmt Cancelled 2", "CANCELLED");
    await named("Stmt Confirmed", "CONFIRMED");
    await saveSetting("invoiceCancelledBooking", "nothingOwed");
    expect((await statement("Stmt Cancelled 2", true)).at(-1)!.balanceCents).toBe(0);
    expect((await statement("Stmt Confirmed", true)).at(-1)!.balanceCents).toBe(10000);
    await saveSetting("invoiceCancelledBooking", "asToday");
  });
});

describe("Books audit Dec 4: Abraham approves the cancelled booking words in Admin (Document Words Approved: cancelled)", () => {
  it("the Owner's choice takes effect only with the approval; withdrawing it goes back to today", async () => {
    const { saveSetting } = await import("@/lib/settings");
    const { cancelledWordsApproved } = await import("@/lib/invoices");
    await saveSetting("invoiceCancelledBooking", "nothingOwed");
    const id = await bookingInvoice("CANCELLED");
    expect(await cancelledWordsApproved()).toBe(false);
    expect((await docDetail(id))!.balanceCents).toBe(10000);
    await saveSetting("booksDocWordsApproved" as never, "cancelled" as never);
    expect(await cancelledWordsApproved()).toBe(true);
    const d = (await docDetail(id))!;
    expect(d.cancelled).toBe(true);
    expect(d.balanceCents).toBe(0);
    await saveSetting("booksDocWordsApproved" as never, "" as never);
    expect((await docDetail(id))!.balanceCents).toBe(10000);
    await saveSetting("invoiceCancelledBooking", "asToday");
  });
});

