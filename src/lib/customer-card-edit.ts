import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { toE164 } from "@/lib/phone";
import { upsertCustomer } from "@/lib/orders";

/**
 * Customer card Edit (approved Nov 24, 2026, item 9; Hark for Abraham, Dec 1, 2026, 1:00 PM ET): on a placed order the
 * Owner and the Secretary change the customer's first name, last name, phone, email, delivery address and
 * instructions, while the order is Awaiting payment and after it is Confirmed, until it is Delivered or Closed. Each
 * save adds a Status History line (who, when, which fields). A new phone is a different number: its own text consent
 * is checked (consent is kept per number, so nothing carries over from the old one).
 */
export const CUSTOMER_EDIT_STATUSES = ["PENDING_PAYMENT", "CONFIRMED", "NEEDS_ATTENTION", "ON_HOLD"] as const;
export const canEditCustomerCard = (role: string, status: string) =>
  (role === "owner" || role === "secretary") && (CUSTOMER_EDIT_STATUSES as readonly string[]).includes(status);

export type CustomerCardInput = { firstName: string; lastName: string; phone: string; email: string; address: string; instructions: string };
export type CustomerCardResult = { ok: true; message: "Saved"; changed: string[] } | { ok: false; message: string };

/** "Moshe Yosef Klein" → first "Moshe", last "Yosef Klein" (the first word is the first name). */
export function splitName(name: string | null | undefined): { firstName: string; lastName: string } {
  const t = (name ?? "").trim().replace(/\s+/g, " ");
  const i = t.indexOf(" ");
  return i < 0 ? { firstName: t, lastName: "" } : { firstName: t.slice(0, i), lastName: t.slice(i + 1) };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FIELD_NAMES: Record<keyof CustomerCardInput, string> = { firstName: "first name", lastName: "last name", phone: "phone", email: "email", address: "delivery address", instructions: "instructions" };

export async function editCustomerCard(orderId: number, input: CustomerCardInput, by: { userId: number | null; role: string; name: string | null }): Promise<CustomerCardResult> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Not saved. Order not found." };
  if (!canEditCustomerCard(by.role, o.status)) return { ok: false, message: by.role === "owner" || by.role === "secretary" ? "Not saved. The customer can be changed only while the order is Awaiting payment or Confirmed (until it is Delivered)." : "Only the Owner and the Secretary can change the customer." };
  const v = {
    firstName: String(input.firstName ?? "").trim().slice(0, 80),
    lastName: String(input.lastName ?? "").trim().slice(0, 80),
    phone: String(input.phone ?? "").trim(),
    email: String(input.email ?? "").trim().slice(0, 200),
    address: String(input.address ?? "").trim().slice(0, 300),
    instructions: String(input.instructions ?? "").replace(/\r\n?/g, "\n").trim().slice(0, 2000),
  };
  if (!v.firstName) return { ok: false, message: "Not saved. Enter the first name." };
  const phone = v.phone ? toE164(v.phone) : null;
  if (v.phone && !phone) return { ok: false, message: "Not saved. The phone number doesn't look right." };
  if (v.email && !EMAIL.test(v.email)) return { ok: false, message: "Not saved. The email doesn't look right." };

  const [c] = o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const was = { ...splitName(c?.name), phone: c?.phone ?? "", email: c?.email ?? "", address: o.deliveryAddress ?? "", instructions: (o.notes ?? "").replace(/\r\n?/g, "\n").trim() };
  const now = { ...v, phone: phone ?? "" };
  const changed = (Object.keys(FIELD_NAMES) as (keyof CustomerCardInput)[]).filter((k) => was[k] !== now[k]);
  if (!changed.length) return { ok: true, message: "Saved", changed: [] };

  const name = [v.firstName, v.lastName].filter(Boolean).join(" ");
  const phoneChanged = changed.includes("phone");
  let customerId = o.customerId;
  if (phoneChanged || !c) {
    // a different number is a different customer record (found by phone, else new), as in New booking; its own consent applies
    customerId = await upsertCustomer(db, { name, phone, email: v.email || null, address: v.address || null });
    await db.update(schema.customers).set({ name, email: v.email || null }).where(eq(schema.customers.id, customerId));
  } else {
    await db.update(schema.customers).set({ name, email: v.email || null }).where(eq(schema.customers.id, c.id));
  }
  const moved = changed.includes("address");
  // the same rule as the order's address box (Audit H2): a new address on an order nothing was paid on is priced again
  const reprice = moved && o.paidCents === 0;
  await db
    .update(schema.orders)
    .set({
      customerId,
      // the order's texts follow the new number (an older separate text number is replaced)
      ...(phoneChanged ? { textPhone: null } : {}),
      deliveryAddress: v.address || null,
      notes: v.instructions || null,
      ...(reprice ? { totalCents: null, deliveryFeeCents: 0, taxCents: 0, deliveryZone: null } : {}),
      updatedAt: new Date(),
    })
    .where(eq(schema.orders.id, orderId));
  if (reprice) await (await import("@/lib/order-pricing")).ensurePriced(orderId);

  const who = by.name ?? (by.role === "owner" ? "Owner" : "Secretary");
  const list = changed.map((k) => FIELD_NAMES[k]);
  const fields = list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}` : list[0];
  await db.insert(schema.orderStatusHistory).values({ orderId, fromStatus: null, toStatus: o.status, userId: by.userId, reason: `Customer changed by ${who}: ${fields}`.slice(0, 1000) });
  const pick = (x: typeof was) => Object.fromEntries(changed.map((k) => [k, x[k]]));
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "order.customer_edited", entityType: "order", entityId: String(orderId), before: pick(was), after: pick(now) });
  return { ok: true, message: "Saved", changed };
}
