import { and, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getPaymentGroup, orderNumber, payingDays } from "@/lib/orders";
import { sendEmail, sendSms } from "@/lib/notify";
import { BUSINESS_NAME, config } from "@/lib/config";
import { businessOrderEmail } from "@/lib/order-email";

/**
 * Paid or Declined on the order (Admin and the orders sheet), with the date and time and the card's last 4 only
 * (Abraham, Nov 12, 2026). A repeated notice for the same Sola reference changes nothing new. Audited.
 */
export async function recordPaymentResult(orderIds: number[], result: "approved" | "declined", last4: string | null, ref: string | null, at = new Date(), cardType: string | null = null) {
  if (!orderIds.length) return;
  const safeLast4 = last4 && /^\d{4}$/.test(last4) ? last4 : null;
  // Hark for Abraham, Nov 30, 2026, 10:23 PM: the card brand the gateway returned is kept with the payment (letters only)
  const brand = cardType && /^[A-Za-z][A-Za-z .]{0,29}$/.test(cardType.trim()) ? cardType.trim() : null;
  // Deep check Nov 30 21:00 E15: a declined try never stamps "Declined" on a day already paid in full (paid another way
  // while the caller was on Sola's line, then star with no charge)
  const notPaid = sql`NOT (${schema.orders.totalCents} IS NOT NULL AND ${schema.orders.paidCents} >= ${schema.orders.totalCents} AND ${schema.orders.paidCents} > 0)`;
  await db.update(schema.orders).set({ paymentResult: result, paymentResultAt: at, cardLast4: safeLast4, updatedAt: at }).where(result === "declined" ? and(inArray(schema.orders.id, orderIds), notPaid) : inArray(schema.orders.id, orderIds));
  await db.insert(schema.auditLog).values({
    action: result === "approved" ? "payment.approved" : "payment.declined",
    entityType: "order",
    entityId: String(orderIds[0]),
    after: { orders: orderIds, result, cardLast4: safeLast4, solaRef: ref, at: at.toISOString(), ...(brand ? { cardType: brand } : {}) },
  });
}

const paidInFull = (o: { paidCents?: number | null; totalCents?: number | null }) => (o.paidCents ?? 0) > 0 && o.totalCents != null && (o.paidCents ?? 0) >= o.totalCents;

/** "Paid Nov 12, 2026, 3:05 PM, card ending 1111" / "Declined ..." for Admin and the orders sheet. */
export function paymentResultLabel(o: { paymentResult: string | null; paymentResultAt: Date | string | null; cardLast4: string | null; paidCents?: number | null; totalCents?: number | null }): string {
  if (!o.paymentResult || !o.paymentResultAt) return "";
  // Sola auto-match Fix 2 (Abraham, Dec 3, 2026): paid in full = no "waiting for Sola's records" banner, however it was paid
  if (o.paymentResult === "card_approved" && paidInFull(o)) return paymentResultLabel({ ...o, paymentResult: "approved" });
  const at = new Date(o.paymentResultAt).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  // Card statuses (Dec 2, 2026): Sola returned approved, not found in Sola's records yet
  const what = o.paymentResult === "approved" ? "Paid" : o.paymentResult === "card_approved" ? "Card Approved, waiting for Sola's records," : "Declined";
  return `${what} ${at}${o.cardLast4 ? `, card ending ${o.cardLast4}` : ""}`;
}

/**
 * Abraham, Nov 30, 2026, 10:38 and 10:45 PM ET (approved, exact words, sentence case): "Please make sure someone is home
 * to receive it." at the end of the delivery details in every booking confirmation text and email for a delivered
 * order, never for one without a delivery address. The same sentence as the phone slot delivery_someone_home (one
 * constant; the main phone session's prompts.ts reads it too).
 */
export { DELIVERY_SOMEONE_HOME } from "@/lib/delivery-someone-home";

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
  const dateOf = await (await import("@/lib/message-dates")).dateFor("payment_received"); // new plan item 39
  const msg = days.length > 1
    ? await messageText("msg_payment_received_days", { number: num, dates: days.map((d) => dateOf(d.order.eventDate)).join(" and ") })
    : await messageText("msg_payment_received", { number: num, date: dateOf(days[0].order.eventDate), pickup: dateOf(days[0].order.pickupDate) });
  return withSummary(msg, num, days as never);
}

/**
 * Abraham, Nov 30, 2026, 12:56 and 12:57 PM ET: the confirmation text keeps its approved sentence, then the key facts,
 * each on its own line (src/lib/paid-summary.ts); "Please make sure someone is home to receive it." is its last line
 * on a delivered order (once).
 */
async function withSummary(msg: string, num: string, days: Parameters<typeof import("@/lib/paid-summary").paidSummary>[1]): Promise<string> {
  const { paidSummary, paidSummaryText } = await import("@/lib/paid-summary");
  const { DELIVERY_SOMEONE_HOME } = await import("@/lib/delivery-someone-home");
  const head = msg.replace(DELIVERY_SOMEONE_HOME, "").trim();
  const { getSettings } = await import("@/lib/settings");
  return `${head}\n\n${paidSummaryText(paidSummary(num, days, (await getSettings()) as never))}`;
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
  const dateOf = await (await import("@/lib/message-dates")).dateFor("payment_received"); // new plan item 39
  const msg0 =
    days.length > 1
      ? await messageText("msg_payment_received_days", { number: num, dates: days.map((d) => dateOf(d.order.eventDate)).join(" and ") })
      : await messageText("msg_payment_received", { number: num, date: dateOf(days[0].order.eventDate), pickup: dateOf(days[0].order.pickupDate) });
  const msg = await withSummary(msg0, num, days as never);
  const { paidSummary, paidSummaryText, paidSummaryHtml } = await import("@/lib/paid-summary");
  const summary = paidSummary(num, days as never, (await (await import("@/lib/settings")).getSettings()) as never);
  // Order/service text only with order-text consent (checked in sendMessage); the email copy goes out as before.
  // To the order's text number (Nov 25, 2026: a different number chosen on box 148 gets every update)
  const textTo = before.order.textPhone || before.customer?.phone;
  // PA-02: during Shabbos or Yom Tov, Admin's choice (default: send at once, today); the payment is recorded either way
  const hold = textTo ? await (await import("@/lib/sms")).paymentTextHold(((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).paymentReceivedTextOnShabbos) : null;
  if (textTo && hold !== "none") await sendSms(textTo, msg, { kind: "transactional", event: "payment_confirmation", orderId, customerId: before.customer?.id, ...(hold ? { holdUntil: hold } : {}) });
  if (before.customer?.email && !opts.skipCustomerEmail) {
    // Deep check W-15: the calendar file and the receipt PDF attached, each only while its switch is on (Off = today)
    const files = await (async () => {
      try {
        const { getSettings } = await import("@/lib/settings");
        const st = (await getSettings()) as Record<string, unknown>;
        const { paidExtras, orderIcs, receiptPdf } = await import("@/lib/paid-extras");
        const x = paidExtras(st);
        return [
          ...(x.calendar ? [{ filename: `hup-up-order-${num}.ics`, content: Buffer.from(orderIcs(summary)).toString("base64") }] : []),
          ...(x.pdf ? [{ filename: `hup-up-receipt-${num}.pdf`, content: receiptPdf(paidSummaryText(summary).split("\n")).toString("base64") }] : []),
        ];
      } catch {
        return [];
      }
    })();
    await sendEmail(before.customer.email, `Order #${num} confirmed`, msg0, files, { card: { html: paidSummaryHtml(summary), text: paidSummaryText(summary) }, hold: "receipt" });
  }
  if (process.env.ADMIN_PHONE) {
    const ownerDate = await (await import("@/lib/message-dates")).dateFor("owner_paid");
    await sendSms(process.env.ADMIN_PHONE, `New paid order #${num}: $${(cents / 100).toFixed(2)} for ${ownerDate(days[0].order.eventDate)}${days.length > 1 ? ` and ${days.length - 1} more day${days.length > 2 ? "s" : ""}` : ""}.`, { kind: "system", event: "owner_alert" });
  }
  // A50 / A51: more staff phones and a short-notice alert (Settings, both Off = today)
  try {
    const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    const { bookingAlertTexts } = await import("@/lib/booking-alerts");
    const dayDate = await (await import("@/lib/message-dates")).dateFor("owner_paid");
    const dayWords = `${dayDate(days[0].order.eventDate)}${days.length > 1 ? ` and ${days.length - 1} more day${days.length > 2 ? "s" : ""}` : ""}`;
    const earliest = days.map((d) => d.order.eventDate).sort()[0];
    for (const t of bookingAlertTexts(st, { orderNumber: num, eventDate: earliest, dayWords, totalText: `$${(cents / 100).toFixed(2)}`, ownerPhone: process.env.ADMIN_PHONE, now: new Date() })) {
      await sendSms(t.to, t.body, { kind: "system", event: "owner_alert" });
    }
  } catch (e) {
    console.error("booking alerts", e);
  }
  // The business gets the full order details by email
  if (config.adminEmail()) {
    const { getSettings } = await import("@/lib/settings");
    const ownerEmailHebrew = (await import("@/lib/message-dates")).hebrewOn("owner_email", (await getSettings().catch(() => null))?.messageDates);
    for (const d of days) {
      const mail = businessOrderEmail(d, days.length > 1 ? (d.order.totalCents ?? d.order.subtotalCents) : cents, ownerEmailHebrew);
      await sendEmail(config.adminEmail(), mail.subject, mail.text, [], { hold: "ownerOrder" });
    }
  }
}
