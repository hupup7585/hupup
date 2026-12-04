import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { todayISO } from "@/lib/dates";

/**
 * New plan A313 / A634 (Dec 3, 2026), Admin side of Phone Line's assignedStaffRoute: a sales rep on each order (who owns
 * it, separate from the project coordinator of A314) and a page with each rep's orders and leads (the website inquiries
 * assigned to them). Switch salesRepsOn, Off = no box and no page, exactly as today. Stored in staff_entries
 * kind "sales_rep" (one open row per order). Nothing is sent to a customer; nothing is deleted.
 */
type St = Record<string, unknown> | null | undefined;
type Who = { userId: number | null; role: string };
export const salesRepsOn = (st: St) => st?.salesRepsOn === true;
export class SalesRepError extends Error {}

const repRow = (orderId: number) =>
  db.select().from(schema.staffEntries)
    .where(and(eq(schema.staffEntries.kind, "sales_rep"), eq(schema.staffEntries.status, "open"), sql`(${schema.staffEntries.data}->>'orderId')::int = ${orderId}`))
    .limit(1);

export async function repOf(orderId: number): Promise<number | null> {
  const [r] = await repRow(orderId);
  const id = Number(r?.data?.repId);
  return r && Number.isInteger(id) ? id : null;
}

/** Owner and Secretary. record: staff_entries "sales_rep" and auditLog "order.sales_rep". */
export async function setRep(orderId: number, repId: number | null, who: Who): Promise<boolean> {
  if (who.role !== "owner" && who.role !== "secretary") throw new SalesRepError("Not allowed.");
  const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new SalesRepError("Order not found.");
  if (repId !== null) {
    const [u] = await db.select({ id: schema.adminUsers.id, role: schema.adminUsers.role }).from(schema.adminUsers).where(and(eq(schema.adminUsers.id, repId), eq(schema.adminUsers.active, true))).limit(1);
    if (!u || u.role === "delivery") throw new SalesRepError("Choose an office staff member.");
  }
  const [cur] = await repRow(orderId);
  const before = cur ? Number(cur.data.repId) : null;
  if (before === repId) return false;
  if (cur) await db.update(schema.staffEntries).set({ status: "replaced" }).where(eq(schema.staffEntries.id, cur.id));
  if (repId !== null) await db.insert(schema.staffEntries).values({ kind: "sales_rep", userId: who.userId, orderId, data: { orderId, repId } } as typeof schema.staffEntries.$inferInsert);
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "order.sales_rep", entityType: "order", entityId: String(orderId), before: { repId: before }, after: { repId } });
  return true;
}

/** Office staff who can be reps (active, not a Delivery login), by name. */
export async function repChoices() {
  const rows = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name, role: schema.adminUsers.role }).from(schema.adminUsers).where(eq(schema.adminUsers.active, true)).orderBy(asc(schema.adminUsers.name));
  return rows.filter((r) => r.role !== "delivery").map((r) => ({ id: r.id, name: r.name }));
}

const CLOSED_ORDER = ["CANCELLED", "PICKED_UP"] as const;
const CLOSED_LEAD = ["converted", "not_proceeding", "spam"];

/** A634: each rep's open orders from today on, and their open leads (website inquiries assigned to them). */
export async function repBoard(today = todayISO()) {
  const reps = await repChoices();
  const entries = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "sales_rep"), eq(schema.staffEntries.status, "open")));
  const byOrder = new Map(entries.map((e) => [Number(e.data.orderId), Number(e.data.repId)]));
  const ids = [...byOrder.keys()].filter((n) => Number.isInteger(n) && n > 0);
  const orders = ids.length
    ? await db.select({ id: schema.orders.id, status: schema.orders.status, eventDate: schema.orders.eventDate, totalCents: schema.orders.totalCents, subtotalCents: schema.orders.subtotalCents, customerId: schema.orders.customerId })
        .from(schema.orders).where(and(inArray(schema.orders.id, ids), notInArray(schema.orders.status, [...CLOSED_ORDER]), sql`${schema.orders.eventDate} >= ${today}`)).orderBy(asc(schema.orders.eventDate))
    : [];
  const leads = reps.length
    ? await db.select({ id: schema.websiteInquiries.id, name: schema.websiteInquiries.name, status: schema.websiteInquiries.status, eventDate: schema.websiteInquiries.eventDate, assignedTo: schema.websiteInquiries.assignedTo })
        .from(schema.websiteInquiries).where(and(inArray(schema.websiteInquiries.assignedTo, reps.map((r) => r.id)), notInArray(schema.websiteInquiries.status, CLOSED_LEAD))).orderBy(asc(schema.websiteInquiries.id))
    : [];
  return reps.map((r) => {
    const mine = orders.filter((o) => byOrder.get(o.id) === r.id);
    return {
      ...r,
      orders: mine,
      totalCents: mine.reduce((s, o) => s + (o.totalCents ?? o.subtotalCents ?? 0), 0),
      leads: leads.filter((l) => l.assignedTo === r.id),
    };
  });
}
