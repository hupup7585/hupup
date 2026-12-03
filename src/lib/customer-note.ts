import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan CR-A-315 (Complete spec p.34, Website-First p.5; approved by Abraham Dec 3, 2026, 1:39 PM ET): a "Note for
 * the Customer" on an order, kept apart from the staff-only order notes (orders.notes), which are never shown to a
 * customer. Behind customerNoteOn (All Settings, Orders, Off). While Off nothing shows anywhere, as today. The note is
 * typed by staff per order and shown on the pay page as typed, with no added words (so no new customer wording).
 */
export const CUSTOMER_NOTE_MAX = 300;
export const customerNoteOn = (st: Record<string, unknown> | null | undefined) => st?.customerNoteOn === true;
export class CustomerNoteError extends Error {}

/** Trims and checks the note: up to 300 characters, plain words, never a card number. "" = no note. */
export function checkCustomerNote(raw: unknown): string {
  const v = String(raw ?? "").replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!v) return "";
  if (v.length > CUSTOMER_NOTE_MAX) throw new CustomerNoteError(`Up to ${CUSTOMER_NOTE_MAX} characters.`);
  if (/[<>]/.test(v)) throw new CustomerNoteError("Plain words only (no < or >).");
  if (/(?:\d[ -]?){13,19}/.test(v)) throw new CustomerNoteError("No card numbers in a note.");
  return v;
}

/** Saves the note (logged as order.customer_note with the old and new text). false = no change. */
export async function saveCustomerNote(orderId: number, note: string, userId: number | null): Promise<boolean> {
  const [o] = await db.select({ n: schema.orders.customerNote }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new CustomerNoteError("Order not found.");
  const before = o.n ?? "";
  if (before === note) return false;
  await db.update(schema.orders).set({ customerNote: note || null }).where(eq(schema.orders.id, orderId));
  await db.insert(schema.auditLog).values({ userId, action: "order.customer_note", entityType: "order", entityId: String(orderId), before: { customerNote: before }, after: { customerNote: note } });
  return true;
}

/** What the customer sees: the notes of the orders on a pay link, while the switch is on (staff notes never). */
export function customerNotesFor(st: Record<string, unknown> | null | undefined, orders: { customerNote?: string | null }[]): string[] {
  if (!customerNoteOn(st)) return [];
  return [...new Set(orders.map((o) => (o.customerNote ?? "").trim()).filter(Boolean))];
}
