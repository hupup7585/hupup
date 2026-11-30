import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * "Delivery info" (decision 13 part 4, Nov 30, 2026, 10:44 PM ET): every order (phone, website, POS) has an editable
 * field for the delivery team, for example details from a voicemail. Each edit is logged (who, when, Eastern). The
 * delivery person sees it on their delivery screen.
 */
export const DELIVERY_INFO_LABEL = "Delivery info";
export const DELIVERY_INFO_EXPLAIN = "Extra details for the delivery team, such as where to set up or who to call. Staff can add to this anytime.";
export const DELIVERY_INFO_MAX = 2000;

const eastern = (d = new Date()) => `${d.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })} ET`;

export async function saveDeliveryInfo(orderId: number, text: string, staff: { userId: number | null; name?: string | null }): Promise<{ ok: boolean; message: string }> {
  const clean = String(text ?? "").replace(/\r\n/g, "\n").trim();
  if (clean.length > DELIVERY_INFO_MAX) return { ok: false, message: `Please keep it under ${DELIVERY_INFO_MAX} characters.` };
  const [o] = await db.select({ id: schema.orders.id, before: schema.orders.deliveryInfo }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  const before = o.before ?? "";
  if (before === clean) return { ok: true, message: "No change." };
  await db.update(schema.orders).set({ deliveryInfo: clean || null, updatedAt: new Date() }).where(eq(schema.orders.id, orderId));
  await db.insert(schema.auditLog).values({ userId: staff.userId, action: "order.delivery_info", entityType: "order", entityId: String(orderId), before: { deliveryInfo: before || null }, after: { deliveryInfo: clean || null, by: staff.name ?? null, at: eastern() } });
  return { ok: true, message: "Delivery info saved." };
}

/** The last edit (who and when, Eastern), for the order page. */
export async function lastDeliveryInfoEdit(orderId: number): Promise<{ by: string | null; at: string | null } | null> {
  const [row] = await db
    .select()
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "order.delivery_info"), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId))))
    .orderBy(desc(schema.auditLog.id))
    .limit(1);
  if (!row) return null;
  const a = (row.after ?? {}) as { by?: string | null; at?: string | null };
  return { by: a.by ?? null, at: a.at ?? null };
}
