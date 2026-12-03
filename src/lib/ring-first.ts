import { and, desc, eq, inArray, isNotNull, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { todayISO } from "@/lib/dates";
import { toE164, usPhone } from "@/lib/phone";

/**
 * New plan F9 and F10 (Rental spec 10.2, checklist #2 and #3), both off by default (today: the line's own list).
 * The phone that rings first for a known caller (a saved customer by caller ID):
 * - F10 "eventDayDriverRoute": on the customer's delivery or pickup day, that stop's driver. "delivery_key": only on main-menu
 *   key 5 (delivery and pickup, line 6); "all_keys": every line. Comes before F9.
 * - F9 "assignedStaffRoute": "last_staff" = the staff member who placed the customer's latest order; "by_hand" = the
 *   Owner's list "customer phone | staff phone" (assignedStaffList).
 * Only active staff phones; null = none (the line rings as today).
 */
export async function ringFirstFor(st: Record<string, unknown>, fromRaw: string | null | undefined, key: string, now = new Date()): Promise<string | null> {
  const driverMode = String(st.eventDayDriverRoute ?? "off");
  const staffMode = String(st.assignedStaffRoute ?? "off");
  // Audit: "key" is the line rung, not the menu key. Main menu key 5 (delivery and pickup) rings line 6 (delivery);
  // line 5 is "issues during your rental" (main menu key 4)
  const wantDriver = driverMode === "all_keys" || (driverMode === "delivery_key" && key === "6");
  if (!wantDriver && staffMode === "off") return null;
  const from = usPhone(fromRaw ?? "");
  if (!from) return null;
  if (staffMode === "by_hand" && !wantDriver) return byHand(st, from);
  const [cust] = await db.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.phone, from)).limit(1);
  if (!cust) return staffMode === "by_hand" ? byHand(st, from) : null;
  if (wantDriver) {
    const today = todayISO(now);
    const rows = await db
      .select({ eventDate: schema.orders.eventDate, pickupDate: schema.orders.pickupDate, d: schema.orders.deliveryDriverId, p: schema.orders.pickupDriverId })
      .from(schema.orders)
      .where(and(eq(schema.orders.customerId, cust.id), inArray(schema.orders.status, ["CONFIRMED", "DELIVERED"]), or(eq(schema.orders.eventDate, today), eq(schema.orders.pickupDate, today))));
    const ids = rows.flatMap((r) => [r.eventDate === today ? r.d : null, r.pickupDate === today ? r.p : null]).filter((x): x is number => x !== null);
    const phone = ids.length ? await staffPhone(ids[0]) : null;
    if (phone) return phone;
  }
  if (staffMode === "last_staff") {
    const [o] = await db.select({ by: schema.orders.createdByStaffId }).from(schema.orders).where(and(eq(schema.orders.customerId, cust.id), isNotNull(schema.orders.createdByStaffId))).orderBy(desc(schema.orders.createdAt)).limit(1);
    return o?.by ? staffPhone(o.by) : null;
  }
  if (staffMode === "by_hand") return byHand(st, from);
  return null;
}

async function staffPhone(id: number): Promise<string | null> {
  const [u] = await db.select({ phone: schema.adminUsers.phone, active: schema.adminUsers.active }).from(schema.adminUsers).where(eq(schema.adminUsers.id, id)).limit(1);
  return u?.active ? toE164(u.phone) : null;
}

export { byHand, checkAssignedList } from "@/lib/assigned-list";
import { byHand } from "@/lib/assigned-list";
