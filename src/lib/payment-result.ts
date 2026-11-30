import { inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getPaymentGroup, orderNumber, payingDays } from "@/lib/orders";
import { sendEmail, sendSms } from "@/lib/notify";
import { BUSINESS_NAME, config } from "@/lib/config";
import { businessOrderEmail } from "@/lib/order-email";
import { messageDate } from "@/lib/dual-date";

/**
 * Paid or Declined on the order (Admin and the orders sheet), with the date and time and the card's last 4 only
 * (Abraham, Nov 12, 2026). A repeated notice for the same Sola reference changes nothing new. Audited.
 */
export async function recordPaymentResult(orderIds: number[], result: "approved" | "declined", last4: string | null, ref: string | null, at = new Date()) {
  if (!orderIds.length) return;
  const safeLast4 = last4 && /^\d{4}$/.test(last4) ? last4 : null;
  await db.update(schema.orders).set({ paymentResult: result, paymentResultAt: at, cardLast4: safeLast4, updatedAt: at }).where(inArray(schema.orders.id, orderIds));
  await db.insert(schema.auditLog).values({
    action: result === "approved" ? "payment.approved" : "payment.declined",
    entityType: "order",
    entityId: String(orderIds[0]),
    after: { orders: orderIds, result, cardLast4: safeLast4, solaRef: ref, at: at.toISOString() },
  });
}

/** "Paid Nov 12, 2026, 3:05 PM, card ending 1111" / "Declined ..." for Admin and the orders sheet. */
export function paymentResultLabel(o: { paymentResult: string | null; paymentResultAt: Date | string | null; cardLast4: string | null }): string {
  if (!o.paymentResult || !o.paymentResultAt) return "";
  const at = new Date(o.paymentResultAt).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  return `${o.paymentResult === "approved" ? "Paid" : "Declined"} ${at}${o.cardLast4 ? `, card ending ${o.cardLast4}` : ""}`;
}

/**
 * Abraham, Nov 30, 2026, 10:38 and 10:45 PM ET (approved, exact words, sentence case): "Please make sure someone is home
 * to receive it." at the end of the delivery details in every booking confirmation text and email for a delivered
 * order, never for one without a delivery address. The same sentence as the phone slot delivery_someone_home (one
 * constant; the main phone session's prompts.ts reads it too).
 */
export { DELIVERY_SOMEONE_HOME } from "@/lib/delivery-someone-home";
async function withSomeoneHome(msg: string, days: { order: { deliveryAddress: string | null } }[]): Promise<string> {
  const { DELIVERY_SOMEONE_HOME } = await import("@/lib/delivery-someone-home");
  return days.some((d) => d.order.deliveryAddress?.trim()) && !msg.includes(DELIVERY_SOMEONE_HOME) ? `${msg.trim()} ${DELIVERY_SOMEONE_HOME}` : msg;
}

/** After a payment (Sola on the website, Stripe on the phone): the customer's confirmation, the owner's alerts. */
/** The customer's payment confirmation text for an order (the same words as the automatic one), or null. */
export async function confirmationText(orderId: number): Promise<string | null> {
  const group = await getPaymentGroup(orderId);
  if (!group) return null;
  // Extra check Pay4: never a "payment received" confirmation while a day needs staff (not confirmed)
  if (group.orders.some((x) => x.order.status === "NEEDS_ATTENTION")) return null;
  const num = orderNumber(orderId);
  const { messageText } = await import("@/lib/ivr/prompts");
  // Deep check 06:00 M17 (item 24's missed path, box 148): only the days actually booked, as the automatic text
  const days = payingDays(group.orders, group.primary);
  const msg = days.length > 1
    ? await messageText("msg_payment_received_days", { number: num, dates: days.map((d) => messageDate(d.order.eventDate)).join(" and ") })
    : await messageText("msg_payment_received", { number: num, date: messageDate(days[0].order.eventDate), pickup: messageDate(days[0].order.pickupDate) });
  return withSomeoneHome(msg, days);
}

export async function paymentReceivedNotices(orderId: number, cents: number, opts: { skipCustomerEmail?: boolean } = {}) {
  const group = await getPaymentGroup(orderId);
  if (!group) return;
  const before = group.primary;
  // Deep check Nov 27 #24: only the days actually booked (never a day cancelled with nothing paid on it)
  const days = payingDays(group.orders, group.primary);
  // A late payment whose items were taken: no "you're all set" message (Abraham, Nov 13, 2026)
  if (days.some((d) => d.order.status === "NEEDS_ATTENTION")) return;
  const num = orderNumber(orderId);
  const { messageText } = await import("@/lib/ivr/prompts");
  const msg0 =
    days.length > 1
      ? await messageText("msg_payment_received_days", { number: num, dates: days.map((d) => messageDate(d.order.eventDate)).join(" and ") })
      : await messageText("msg_payment_received", { number: num, date: messageDate(days[0].order.eventDate), pickup: messageDate(days[0].order.pickupDate) });
  const msg = await withSomeoneHome(msg0, days);
  // Order/service text only with order-text consent (checked in sendMessage); the email copy goes out as before.
  // To the order's text number (Nov 25, 2026: a different number chosen on box 148 gets every update)
  const textTo = before.order.textPhone || before.customer?.phone;
  if (textTo) await sendSms(textTo, msg, { kind: "transactional", event: "payment_confirmation", orderId, customerId: before.customer?.id });
  if (before.customer?.email && !opts.skipCustomerEmail) await sendEmail(before.customer.email, `Order #${num} confirmed`, msg);
  if (process.env.ADMIN_PHONE) {
    await sendSms(process.env.ADMIN_PHONE, `New paid order #${num}: $${(cents / 100).toFixed(2)} for ${messageDate(days[0].order.eventDate)}${days.length > 1 ? ` and ${days.length - 1} more day${days.length > 2 ? "s" : ""}` : ""}.`, { kind: "system", event: "owner_alert" });
  }
  // The business gets the full order details by email
  if (config.adminEmail()) {
    for (const d of days) {
      const mail = businessOrderEmail(d, days.length > 1 ? (d.order.totalCents ?? d.order.subtotalCents) : cents);
      await sendEmail(config.adminEmail(), mail.subject, mail.text);
    }
  }
}
