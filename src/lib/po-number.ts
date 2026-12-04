import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { cleanWords } from "@/lib/draft-words";

/**
 * Payments A74 (Abraham's approved list, Dec 3, 2026): a customer's purchase order (PO) number on an order (schools and
 * organizations, main-menu key 8 customers). Admin switch poNumberOn (Payments), Off by default (today: no PO field).
 * Staff enter it on the order page; the invoice shows it only with the APPROVED label words (invoicePoLabel, draft
 * until Abraham approves them). Nothing is charged or sent.
 */
type S = Record<string, unknown>;
const on = (v: unknown) => v === true || v === "true";
type By = { userId: number | null; name: string };

export function poNumberOn(s: S): boolean {
  return on(s.poNumberOn);
}

export const cleanPo = (v: string) => v.trim().replace(/\s+/g, " ").slice(0, 40);
export const PO_RE = /^[A-Za-z0-9#\-/. ]{1,40}$/;

/** The invoice line: the approved label and the number, or null (switch Off, no approved label or no number). */
export function poInvoiceLine(s: S, po: string | null | undefined): string | null {
  const label = cleanWords(s.invoicePoLabel);
  const n = cleanPo(String(po ?? ""));
  if (!poNumberOn(s) || !label || !n) return null;
  return label.includes("{po}") ? label.replace(/\{po\}/g, n) : `${label} ${n}`;
}

/** Saves (or clears with "") the order's PO number. */
export async function setPoNumber(orderId: number, value: string, by: By): Promise<{ ok: boolean; message: string }> {
  const n = cleanPo(value);
  if (n && !PO_RE.test(n)) return { ok: false, message: "Use letters, digits, spaces and # - / . only (up to 40)." };
  const [o] = await db.select({ id: schema.orders.id, was: schema.orders.poNumber }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  await db.update(schema.orders).set({ poNumber: n || null }).where(eq(schema.orders.id, orderId));
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.po_number", entityType: "order", entityId: String(orderId), before: { po: o.was }, after: { po: n || null, by: by.name } });
  return { ok: true, message: n ? `PO number saved: ${n}.` : "PO number cleared." };
}
