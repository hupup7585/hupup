import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { balanceDueCents } from "@/lib/balance-due";
import { formatPhone } from "@/lib/phone";

/**
 * Edit order (Abraham, Nov 30, 2026, 10:05 PM ET): "By every order on the right side ... we should be able to edit the
 * order and it should open the first page ... And it should only charge the card the amount of the things the person
 * added." Owner and Secretary, on any order that is not Cancelled.
 * Add items (Abraham, Nov 30, 2026, 10:35 PM ET): items can be added to an order of any status except Cancelled; a
 * Delivered or Picked-up order can only get more items (its date, its items' quantities and the customer stay as they
 * are), everything else can be changed as before.
 */
// Admin deep audit (Dec 1, 2026): HOLD is a phone caller's cart still being built (as Charge card now: "still being
// booked"); editing it from Admin while the caller is on the line would fight the call
export const EDIT_BLOCKED_STATUSES = ["CANCELLED", "HOLD"] as const;
export const ADD_ONLY_STATUSES = ["DELIVERED", "PICKED_UP"] as const;
export const addOnly = (status: string) => (ADD_ONLY_STATUSES as readonly string[]).includes(status);
/** Open question for Abraham (Message 82, Dec 2, 2026: "not Delivered"; Nov 30: Delivered can still get items added).
 *  The Owner's switch editDeliveredOrders: "yes" (today) keeps Edit Order (add items only) on Delivered and Picked-up
 *  orders; "no" hides it there. */
export const editDeliveredOn = (st?: Record<string, unknown> | null) => String(st?.editDeliveredOrders ?? "yes") !== "no";
/**
 * Deep check A-01 (Dec 3, 2026): the two Staff > Roles ticks for Delivered and Picked-up orders. "Add items" lets the
 * person use Edit Order there (add items only, Q56); "full edit" lets them also take items off and change the date,
 * customer and address. The Owner always adds items; the Owner's full edit is the setting editDeliveredOrders = "full"
 * (default "yes" = add items only, as today).
 */
export type EditRights = { add: boolean; full: boolean };
export async function editRights(s: { userId: number | null; role: string }, st?: Record<string, unknown> | null): Promise<EditRights> {
  if (s.role === "owner") return { add: true, full: String(st?.editDeliveredOrders ?? "yes") === "full" };
  // deep check AD-05 (c): "owner" = only the Owner adds items to Delivered and Picked-up orders
  if (String(st?.editDeliveredOrders ?? "yes") === "owner") return { add: false, full: false };
  const { can } = await import("@/lib/staff-perms");
  const who = { userId: s.userId, role: s.role as "secretary" };
  return { add: await can(who, "action:editOrderAdd"), full: await can(who, "action:editOrderFull") };
}
/** Decided item A28 (Dec 1-2, 2026): Edit Order for the Owner and Secretary (the decision); the alternative, the Owner
 *  only, is a switch (editOrderOwnerOnly, Off). */
export const editOwnerOnly = (st?: Record<string, unknown> | null) => st?.editOrderOwnerOnly === true;
export const canEditOrder = (role: string, status: string, st?: Record<string, unknown> | null, rights?: EditRights) =>
  (role === "owner" || (role === "secretary" && !editOwnerOnly(st))) && !(EDIT_BLOCKED_STATUSES as readonly string[]).includes(status) && (!addOnly(status) || (editDeliveredOn(st) && (!rights || rights.add || rights.full)));
/** Add items only on this order for this person (a Delivered or Picked-up order, without the full-edit right). */
export const addOnlyFor = (status: string, rights?: EditRights) => addOnly(status) && !rights?.full;

export type EditPrefill = {
  orderId: number;
  date: string;
  thuSun: boolean;
  items: Record<string, number>;
  form: { name: string; phone: string; email: string; address: string; deliveryTime: string; notes: string };
  taxExempt: boolean;
  totalCents: number | null;
  paidCents: number;
  cardLast4: string | null;
  /** a delivered or picked-up order: items can only be added */
  addOnly: boolean;
  /** deep audit (Dec 1, 2026): the order's services and their share of the tax, so the page's total is the order's */
  servicesCents: number;
  servicesTaxCents: number;
  /** new plan WF-4.4: when the order was last changed, as the page was opened (for the conflict check) */
  loadedAt: string;
};

/** The order as New booking's first page shows it, ready to change. */
export async function editPrefill(orderId: number, rights?: EditRights): Promise<EditPrefill | null> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return null;
  const lines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  const items: Record<string, number> = {};
  for (const l of lines) items[l.productId] = (items[l.productId] ?? 0) + l.qty; // laser lines are one per set
  const [c] = o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const thursday = new Date(`${o.eventDate}T12:00:00Z`).getUTCDay() === 4;
  return {
    orderId: o.id,
    date: o.eventDate,
    thuSun: thursday && o.pickupDate === addDays(o.eventDate, 4),
    items,
    form: { name: c?.name ?? "", phone: (o.textPhone || c?.phone) ? formatPhone((o.textPhone || c?.phone)!) : "", email: c?.email ?? "", address: o.deliveryAddress ?? "", deliveryTime: o.deliveryTime ?? "", notes: o.notes ?? "" },
    taxExempt: o.taxExempt,
    totalCents: o.totalCents,
    paidCents: o.paidCents,
    cardLast4: o.cardLast4,
    addOnly: addOnlyFor(o.status, rights),
    servicesCents: o.servicesCents ?? 0,
    servicesTaxCents: o.servicesTaxCents ?? 0,
    loadedAt: new Date(o.updatedAt).toISOString(),
  };
}

/**
 * The money after an edit. Never charged or refunded by itself:
 * - chargeCents: what is still due (the added items, with their delivery and tax change); with money already paid, only
 *   the difference is asked for, never the whole total again.
 * - refundCents: money kept above the new total (an item taken off); staff are asked before anything is refunded.
 */
export function editMoney(o: { totalCents: number | null; subtotalCents: number; paidCents: number; refundedCents: number; refundDueAgainCents?: number | null }): { chargeCents: number; refundCents: number } {
  const total = o.totalCents ?? o.subtotalCents;
  return { chargeCents: Math.max(0, balanceDueCents(o)), refundCents: Math.max(0, o.paidCents - o.refundedCents - total) };
}

/** What changed, in plain words, for the order's history and the audit log. */
export function describeEdit(
  before: { date: string; pickup: string; items: Record<string, number>; name: string; phone: string; email: string; address: string; notes: string; totalCents: number | null },
  after: typeof before,
  names: Record<string, string>,
): string[] {
  const out: string[] = [];
  const money = (c: number | null) => (c === null ? "no price yet" : `$${(c / 100).toFixed(2)}`);
  if (before.date !== after.date) out.push(`date ${before.date} → ${after.date}`);
  if (before.pickup !== after.pickup) out.push(`pickup ${before.pickup} → ${after.pickup}`);
  for (const id of new Set([...Object.keys(before.items), ...Object.keys(after.items)])) {
    const a = before.items[id] ?? 0;
    const b = after.items[id] ?? 0;
    if (a !== b) out.push(`${names[id] ?? `item ${id}`} ${a} → ${b}`);
  }
  for (const k of ["name", "phone", "email", "address", "notes"] as const) if (before[k].trim() !== after[k].trim()) out.push(k === "notes" ? "notes changed" : `${k} "${before[k]}" → "${after[k]}"`);
  if (before.totalCents !== after.totalCents) out.push(`total ${money(before.totalCents)} → ${money(after.totalCents)}`);
  return out;
}

/**
 * New plan WF-4.4 (Website-First p.6, "conflict warning if another employee is editing the same order"; Dec 3, 2026):
 * with the Owner's switch on, a save is refused when the order changed after the page was opened. Says who and when
 * (from the order's history when a person did it). Null = no conflict.
 */
export async function editConflict(o: { id: number; updatedAt: Date | string }, loadedAt: string | null | undefined): Promise<string | null> {
  if (!loadedAt) return null;
  const opened = Date.parse(loadedAt);
  const changed = new Date(o.updatedAt).getTime();
  if (!Number.isFinite(opened) || !(changed > opened)) return null;
  const { and, desc, gt } = await import("drizzle-orm");
  const { dualDateTime } = await import("@/lib/dual-date");
  const [h] = await db
    .select({ at: schema.orderStatusHistory.at, name: schema.adminUsers.name, userId: schema.orderStatusHistory.userId })
    .from(schema.orderStatusHistory)
    .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.orderStatusHistory.userId))
    .where(and(eq(schema.orderStatusHistory.orderId, o.id), gt(schema.orderStatusHistory.at, new Date(opened))))
    .orderBy(desc(schema.orderStatusHistory.at))
    .limit(1);
  const who = h ? (h.name ?? (h.userId ? "Another staff member" : "The Owner or the system")) : "Someone else (or the system)";
  return `Not saved. ${who} changed this order at ${dualDateTime(h?.at ?? new Date(changed))}, after you opened it. Nothing was changed. Reload the page to see the order as it is now, then make your change again.`;
}

/**
 * New plan WF-4.4-11, second half (Dec 3, 2026): a warning when the Edit Order page opens while another staff member
 * opened the same order in the last 15 minutes (and nobody saved it since). Behind editPresenceOn (default Off = no
 * warning and nothing recorded, as today). Each open is kept in the activity log ("order.edit_opened").
 */
export const EDIT_PRESENCE_MINUTES = 15;
export const editPresenceOn = (s: Record<string, unknown>) => s.editPresenceOn === true;

/**
 * Difference D-6 (Website-First p6 §4.4 and Complete Rental p6 §4.1 say "warn"; the checklist item 325 says "lock";
 * Main proof part 1, Dec 3, 2026). Both are built, the warning is today's choice. With orderEditLockOn (Owner switch,
 * default Off = no lock, as today) the person who opened an order to edit first holds it for 15 minutes: anyone who
 * opened it after them cannot save until that person saves, or 15 minutes have passed since they opened it. The
 * opens are the same "order.edit_opened" rows the presence warning keeps (recorded while either switch is on).
 */
export const orderEditLockOn = (s: Record<string, unknown>) => s.orderEditLockOn === true || s.orderEditLockOn === "true";

export async function editLockedBy(orderId: number, userId: number | null, now = new Date()): Promise<{ name: string; at: Date } | null> {
  const { and, asc, desc, gt, ne, isNotNull } = await import("drizzle-orm");
  const since = new Date(now.getTime() - EDIT_PRESENCE_MINUTES * 60_000);
  const opened = (u: number | null) => and(eq(schema.auditLog.action, "order.edit_opened"), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId)), gt(schema.auditLog.createdAt, since), u === null ? undefined : eq(schema.auditLog.userId, u));
  // my own latest open (none recorded = now)
  const [mine] = userId === null ? [] : await db.select({ at: schema.auditLog.createdAt }).from(schema.auditLog).where(opened(userId)).orderBy(desc(schema.auditLog.createdAt)).limit(1);
  const myOpen = mine ? new Date(mine.at) : now;
  const [o] = await db.select({ u: schema.orders.updatedAt }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  const savedAt = o ? new Date(o.u).getTime() : 0;
  const others = await db
    .select({ at: schema.auditLog.createdAt, name: schema.adminUsers.name })
    .from(schema.auditLog)
    .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.auditLog.userId))
    .where(and(opened(null), isNotNull(schema.auditLog.userId), userId === null ? undefined : ne(schema.auditLog.userId, userId)))
    .orderBy(asc(schema.auditLog.createdAt));
  // the first person who opened it before me and has not saved since holds the lock
  const holder = others.find((x) => new Date(x.at).getTime() < myOpen.getTime() && savedAt <= new Date(x.at).getTime());
  return holder ? { name: holder.name ?? "Another staff member", at: new Date(holder.at) } : null;
}

export async function noteEditOpened(orderId: number, userId: number | null, now = new Date()): Promise<{ name: string; at: Date } | null> {
  const { and, desc, gt, ne, isNotNull } = await import("drizzle-orm");
  const since = new Date(now.getTime() - EDIT_PRESENCE_MINUTES * 60_000);
  const [other] = await db
    .select({ at: schema.auditLog.createdAt, name: schema.adminUsers.name })
    .from(schema.auditLog)
    .leftJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.auditLog.userId))
    .where(and(eq(schema.auditLog.action, "order.edit_opened"), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId)), gt(schema.auditLog.createdAt, since), isNotNull(schema.auditLog.userId), userId === null ? undefined : ne(schema.auditLog.userId, userId)))
    .orderBy(desc(schema.auditLog.createdAt))
    .limit(1);
  await db.insert(schema.auditLog).values({ userId, action: "order.edit_opened", entityType: "order", entityId: String(orderId), createdAt: now });
  if (!other) return null;
  // a save after that person opened it means they are done (their save moved the order's last-changed time)
  const [o] = await db.select({ u: schema.orders.updatedAt }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (o && new Date(o.u).getTime() > new Date(other.at).getTime()) return null;
  return { name: other.name ?? "Another staff member", at: new Date(other.at) };
}
