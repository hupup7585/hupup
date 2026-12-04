import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { balanceDueCents } from "@/lib/balance-due";

/**
 * New plan, Abraham's list of Dec 3, 2026, 2:52 PM ET (Admin), the Orders list, each behind its own switch (all Off =
 * the list exactly as today):
 * - A346 choose the columns (ordersColumnsPickOn)       - A347 saved views per staff member (ordersSavedViewsOn)
 * - A351 filter by Terms signed or not (ordersTermsFilterOn)
 * - A765 an Amount Due column (ordersDueColumnOn)
 * - A349 bulk actions on ticked orders: add a team note, add a to-do, show only the ticked orders to print
 *   (ordersBulkOn). Bulk Mark Returned and A350 bulk delete or bulk line edits are NOT built: a status change can start
 *   customer texts, orders are never deleted, and line edits change money. Questions for Abraham.
 */
type St = Record<string, unknown> | null | undefined;
const on = (st: St, k: string) => st?.[k] === true;
export const ordersColumnsPickOn = (st: St) => on(st, "ordersColumnsPickOn");
export const ordersSavedViewsOn = (st: St) => on(st, "ordersSavedViewsOn");
export const ordersTermsFilterOn = (st: St) => on(st, "ordersTermsFilterOn");
export const ordersDueColumnOn = (st: St) => on(st, "ordersDueColumnOn");
export const ordersBulkOn = (st: St) => on(st, "ordersBulkOn");

/** Today's columns, in today's order. "due" is added only with ordersDueColumnOn. */
export const BASE_COLUMNS = ["number", "customer", "dates", "items", "channel", "placedBy", "total", "paid", "status"] as const;
export type ListColumn = (typeof BASE_COLUMNS)[number] | "due";
export const ALWAYS_SHOWN: ListColumn = "number";
export const COLUMN_LABEL: Record<ListColumn, string> = { number: "Order", customer: "Customer", dates: "Dates", items: "Items", channel: "Channel", placedBy: "Placed By", total: "Total", paid: "Paid", due: "Amount Due", status: "Status" };

export function allColumns(st: St): ListColumn[] {
  const cols: ListColumn[] = [...BASE_COLUMNS];
  if (ordersDueColumnOn(st)) cols.splice(cols.indexOf("paid") + 1, 0, "due");
  return cols;
}

/** The columns to show: all of them, less the ones in ?hide= (only while ordersColumnsPickOn; Order always stays). */
export function shownColumns(st: St, hide: string | undefined | null): ListColumn[] {
  const cols = allColumns(st);
  if (!ordersColumnsPickOn(st)) return cols;
  const off = new Set(String(hide ?? "").split(",").map((s) => s.trim()));
  return cols.filter((c) => c === ALWAYS_SHOWN || !off.has(c));
}

/** A765: what is still owed on a row, by the same rule as the order page (balanceDueCents), never below zero. */
export function amountDueCents(o: { total_cents: number | null; subtotal_cents: number; paid_cents: number; refund_due_again_cents?: number | null; status?: string }): number {
  if (o.status === "CANCELLED") return 0;
  return Math.max(0, balanceDueCents({ totalCents: o.total_cents, subtotalCents: o.subtotal_cents, paidCents: Number(o.paid_cents ?? 0), refundDueAgainCents: o.refund_due_again_cents ?? 0 }));
}

/** A351: which of these orders have a signed Terms record. */
export async function signedOrderIds(ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const rows = await db.selectDistinct({ id: schema.termsAcceptances.orderId }).from(schema.termsAcceptances).where(inArray(schema.termsAcceptances.orderId, ids));
  return new Set(rows.map((r) => Number(r.id)));
}
export function termsFilter<T extends { id: number }>(rows: T[], mode: string | undefined, signed: Set<number>): T[] {
  if (mode === "signed") return rows.filter((r) => signed.has(r.id));
  if (mode === "unsigned") return rows.filter((r) => !signed.has(r.id));
  return rows;
}

/** A347: the filter keys a saved view keeps; anything else in the address is dropped. */
export const VIEW_KEYS = ["q", "status", "from", "to", "placedBy", "cancelled", "terms", "hide"] as const;
export function cleanViewQuery(raw: string): string {
  const src = new URLSearchParams(String(raw ?? "").replace(/^\?/, ""));
  const out = new URLSearchParams();
  for (const k of VIEW_KEYS) {
    const v = src.get(k);
    if (v) out.set(k, v.slice(0, 200));
  }
  return out.toString();
}

export class ViewError extends Error {}
const VIEW_KIND = "orders_view";

/** record: auditLog "orders.view_save". Saved for this staff member only. */
export async function saveView(userId: number, name: unknown, query: string): Promise<number> {
  const n = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!n) throw new ViewError("Give the view a name.");
  const q = cleanViewQuery(query);
  const [row] = await db.insert(schema.staffEntries).values({ kind: VIEW_KIND, userId, data: { name: n, query: q } }).returning({ id: schema.staffEntries.id });
  await db.insert(schema.auditLog).values({ userId, action: "orders.view_save", entityType: "staff_entry", entityId: String(row.id), after: { name: n, query: q } });
  return row.id;
}

export async function listViews(userId: number): Promise<{ id: number; name: string; query: string }[]> {
  const rows = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, VIEW_KIND), eq(schema.staffEntries.userId, userId), eq(schema.staffEntries.status, "open"))).orderBy(desc(schema.staffEntries.createdAt));
  return rows.map((r) => ({ id: r.id, name: String(r.data.name ?? ""), query: String(r.data.query ?? "") }));
}

/** Taken off the list (status "removed"), never deleted; only the person's own views. record: auditLog "orders.view_remove". */
export async function removeView(userId: number, id: number): Promise<boolean> {
  const r = await db.update(schema.staffEntries).set({ status: "removed", decidedBy: userId, decidedAt: new Date() }).where(and(eq(schema.staffEntries.id, id), eq(schema.staffEntries.kind, VIEW_KIND), eq(schema.staffEntries.userId, userId), eq(schema.staffEntries.status, "open"))).returning({ id: schema.staffEntries.id });
  if (!r.length) return false;
  await db.insert(schema.auditLog).values({ userId, action: "orders.view_remove", entityType: "staff_entry", entityId: String(id) });
  return true;
}

/** A349: the ticked order ids (whole numbers only, at most 200). */
export function parseIds(raw: unknown[]): number[] {
  return [...new Set(raw.map((v) => String(v)).filter((v) => /^\d{1,9}$/.test(v)).map(Number))].slice(0, 200);
}

/** A349: only ids of orders that really exist (a typed-in number is dropped). */
export async function existingOrderIds(ids: number[]): Promise<number[]> {
  if (!ids.length) return [];
  const rows = await db.select({ id: schema.orders.id }).from(schema.orders).where(inArray(schema.orders.id, ids));
  const have = new Set(rows.map((r) => r.id));
  return ids.filter((id) => have.has(id));
}
