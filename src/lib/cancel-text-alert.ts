import { and, asc, eq, gte, inArray, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { todayISO } from "@/lib/dates";

/**
 * O-09 (deep check, Dec 2, 2026): CANCEL is one of the carrier opt-out words, so a customer who texts CANCEL to cancel
 * a booking is unsubscribed from texts and the booking stays as it is. When that number has an upcoming booking, the
 * Owner gets an alert (Messages and triggers > Owner alerts > "cancel_text", OFF by default) to call them. The opt-out
 * itself never changes. Internal words only (to the Owner); nothing goes to the customer.
 */
const LIVE = ["HOLD", "PENDING_PAYMENT", "CONFIRMED", "ON_HOLD", "NEEDS_ATTENTION"] as const;
export const CANCEL_TEXT = /\bcancel(?:l?ed|l?ing|lation)?\b/i;

export async function cancelTextAlert(from: string, text: string, customerId: number | null, now = new Date()): Promise<{ alerted: boolean; orderId?: number }> {
  if (!CANCEL_TEXT.test(text)) return { alerted: false };
  const today = todayISO(now);
  const owner = or(eq(schema.orders.textPhone, from), customerId ? eq(schema.orders.customerId, customerId) : undefined);
  const [o] = await db
    .select({ id: schema.orders.id, eventDate: schema.orders.eventDate })
    .from(schema.orders)
    .where(and(owner, gte(schema.orders.eventDate, today), inArray(schema.orders.status, [...LIVE])))
    .orderBy(asc(schema.orders.eventDate))
    .limit(1);
  if (!o) return { alerted: false };
  const name = customerId ? ((await db.select({ name: schema.customers.name }).from(schema.customers).where(eq(schema.customers.id, customerId)))[0]?.name ?? from) : from;
  const { ownerAlertEmail } = await import("@/lib/owner-alert-routes");
  const subject = `${name} texted CANCEL and has a booking on ${o.eventDate} (#${o.id})`;
  const body = `${name} (${from}) texted: "${text.trim().slice(0, 300)}"\n\nCANCEL is a texting opt-out word: they are now unsubscribed from texts. Their booking #${o.id} on ${o.eventDate} was not changed. Please call them to check whether they meant to cancel the booking.`;
  const r = await ownerAlertEmail("cancel_text", process.env.ADMIN_EMAIL || "", subject, body);
  return { alerted: r.sent, orderId: o.id };
}
