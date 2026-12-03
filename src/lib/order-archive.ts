/**
 * New plan CR-4 (Complete Rental p6 §4.1 "archive instead of delete", plan item 32; Abraham's rules, Dec 3, 2026,
 * 1:39 PM ET: today's behavior stays the default, nothing live is ever deleted). Migration 0174.
 *
 * Behind the Owner switch orderArchiveOn (General Settings), OFF by default: off = exactly today (no Archive button, and
 * every order is listed, archived or not). While on, the Owner archives a finished order (Cancelled, Picked Up or Hold
 * Expired: it holds no stock and needs no work) from its order page. The order is hidden from the All Orders list and its
 * download; nothing else changes: its items, services, payments, refunds, texts and status history all stay, and it still
 * counts in every report. Unarchive brings it back, and is always allowed (also with the switch off), so no order is
 * ever stuck hidden. Each archive and unarchive is kept in Activity (audit log).
 *
 * Deleting is a separate safety: the database trigger orders_no_delete (migration 0136, switch ordersNoDeleteOn, Off by
 * default) refuses any delete of an order while on. The ON DELETE rules of the order's lines are not changed here (see
 * docs/cr4-restrict-plan.md).
 */
import { eq, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";

export const ARCHIVABLE_STATUSES = ["CANCELLED", "PICKED_UP", "HOLD_EXPIRED"] as const;
type Who = { userId: number | null; role: string; name?: string | null };
export type ArchiveResult = { ok: boolean; message: string };

const isOn = (v: unknown) => v === true || v === "true" || v === "on";
export const orderArchiveOnIn = (s: Record<string, unknown>) => isOn(s.orderArchiveOn);

export async function orderArchiveOn(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  return orderArchiveOnIn((await getSettings()) as unknown as Record<string, unknown>);
}

/** The list condition (alias o): archived orders are left out while the switch is on, unless Show Archived is ticked. */
export function archiveListSql(on: boolean, showArchived: boolean): SQL {
  if (!on) return sql`TRUE`; // today: every order listed
  return showArchived ? sql`o.archived_at IS NOT NULL` : sql`o.archived_at IS NULL`;
}

export async function archiveOrder(orderId: number, who: Who): Promise<ArchiveResult> {
  if (who.role !== "owner") return { ok: false, message: "Only the Owner can archive an order." };
  if (!(await orderArchiveOn())) return { ok: false, message: "Archiving orders is turned off in General Settings." };
  const [o] = await db.select({ status: schema.orders.status, archivedAt: schema.orders.archivedAt }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  if (o.archivedAt) return { ok: true, message: "This order is already archived." };
  if (!(ARCHIVABLE_STATUSES as readonly string[]).includes(o.status)) return { ok: false, message: "Only a cancelled, picked up or ended hold order can be archived. Finish or cancel it first." };
  const by = who.name || "Owner";
  // only while still not archived and still finished (a status change in between keeps it listed)
  const r = await db.execute(sql`UPDATE orders SET archived_at = now(), archived_by = ${by} WHERE id = ${orderId} AND archived_at IS NULL AND status IN ('CANCELLED', 'PICKED_UP', 'HOLD_EXPIRED') RETURNING id`);
  if (!r.rows.length) return { ok: false, message: "Not archived: the order changed. Open it again and retry." };
  await db.insert(schema.auditLog).values({ userId: who.userId ?? null, action: "order.archived", entityType: "order", entityId: String(orderId), before: { archived: false, status: o.status }, after: { archived: true, by } });
  return { ok: true, message: "Archived. It is hidden from All Orders (Show Archived lists it) and everything on it is kept." };
}

/** Back on the lists. Always allowed for the Owner, also with the switch off. */
export async function unarchiveOrder(orderId: number, who: Who): Promise<ArchiveResult> {
  if (who.role !== "owner") return { ok: false, message: "Only the Owner can unarchive an order." };
  const r = await db.execute(sql`UPDATE orders SET archived_at = NULL, archived_by = NULL WHERE id = ${orderId} AND archived_at IS NOT NULL RETURNING id`);
  if (!r.rows.length) return { ok: true, message: "This order is not archived." };
  await db.insert(schema.auditLog).values({ userId: who.userId ?? null, action: "order.unarchived", entityType: "order", entityId: String(orderId), before: { archived: true }, after: { archived: false, by: who.name || "Owner" } });
  return { ok: true, message: "Unarchived. The order is back on All Orders." };
}
