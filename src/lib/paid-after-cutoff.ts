import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * Decision 14 (Nov 30, 2026, 10:47 PM ET, final): a customer who opened the Sola card page before the Shabbes / Yom Tov
 * cut-off but whose payment came in AFTER it is flagged to the Owner, never silently accepted. The main phone session
 * records the payment, keeps the hold and sets the order to NEEDS_ATTENTION with the reason "paid_after_cutoff" (and
 * emails the Owner after havdalah). Here: the red tag and its explanation in Admin, and the Owner's Confirm / Cancel.
 */
export const PAID_AFTER_CUTOFF_REASON = "paid_after_cutoff";
export const PAID_AFTER_CUTOFF_TAG = "Paid after Shabbos cut-off – Owner review";
export const PAID_AFTER_CUTOFF_EXPLAIN = "This customer paid after our Shabbos or Yom Tov closing time. Please review before confirming.";

/** The reason saved with NEEDS_ATTENTION (the reason itself, or a reason that starts with it). */
export const isPaidAfterCutoff = (reason: string | null | undefined) => {
  const r = String(reason ?? "").trim();
  return r === PAID_AFTER_CUTOFF_REASON || r.startsWith(`${PAID_AFTER_CUTOFF_REASON}:`) || r.startsWith(`${PAID_AFTER_CUTOFF_REASON} `);
};

const eastern = (d = new Date()) => `${d.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })} ET`;

/**
 * The Owner's review: Confirm (the booking goes ahead) or Cancel (the booking is cancelled and its items freed; the
 * payment stays recorded, so a refund is made in Sola). Only for an order still flagged. Logged who and when, Eastern.
 */
export async function reviewPaidAfterCutoff(orderId: number, choice: "confirm" | "cancel", userId: number | null): Promise<{ ok: boolean; message: string }> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  const { latestAttentionReason } = await import("@/lib/status-history");
  if (o.status !== "NEEDS_ATTENTION" || !isPaidAfterCutoff(await latestAttentionReason(orderId))) return { ok: false, message: "This order is not waiting for the Owner's review any more." };
  // Deep check Nov 30 06:00 A5: Confirm pressed twice (a double click, two tabs) passed the check above twice and sent the
  // customer the payment-received text and email twice. The review is claimed once, under the order's row lock.
  const claimed = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`);
    const done = await tx.execute(sql`SELECT 1 FROM audit_log WHERE action = 'order.paid_after_cutoff_review_claim' AND entity_type = 'order' AND entity_id = ${String(orderId)} AND created_at > now() - interval '2 minutes' LIMIT 1`);
    if (done.rows.length) return false;
    await tx.insert(schema.auditLog).values({ userId, action: "order.paid_after_cutoff_review_claim", entityType: "order", entityId: String(orderId), after: { choice } });
    return true;
  });
  if (!claimed) return { ok: false, message: "This order is not waiting for the Owner's review any more." };
  const { setOrderStatus, getPaymentGroup } = await import("@/lib/orders");
  // Deep check Nov 30 (06:15 merge): the payment covers every day of the booking, so every day still flagged for this
  // review is confirmed or cancelled together (one day was left in Needs attention)
  const group = await getPaymentGroup(orderId);
  const days: typeof o[] = [];
  for (const d of group?.orders ?? []) {
    if (d.order.id === orderId) continue;
    if (d.order.status === "NEEDS_ATTENTION" && isPaidAfterCutoff(await latestAttentionReason(d.order.id))) days.push(d.order);
  }
  days.unshift(o);
  for (const d of days) {
    if (choice === "confirm") await setOrderStatus(d.id, "CONFIRMED", { holdExpiresAt: null }, { reason: "Paid after the Shabbos / Yom Tov cut-off: confirmed by the Owner", userId });
    else await setOrderStatus(d.id, "CANCELLED", { holdExpiresAt: null }, { reason: "Paid after the Shabbos / Yom Tov cut-off: cancelled by the Owner (refund the payment in Sola)", userId });
  }
  // The customer's "payment received" text / email was held until the Owner confirms (decision 14): it goes out now, once,
  // with the approved words, as for every other paid booking
  if (choice === "confirm") {
    const { paymentReceivedNotices } = await import("@/lib/payment-result");
    await paymentReceivedNotices(group?.primary.order.id ?? orderId, days.reduce((n, d) => n + d.paidCents, 0)).catch((e) => console.error("[paid after cut-off] notice", (e as Error).message));
  }
  await db.insert(schema.auditLog).values({ userId, action: choice === "confirm" ? "order.paid_after_cutoff_confirmed" : "order.paid_after_cutoff_cancelled", entityType: "order", entityId: String(orderId), after: { paidCents: o.paidCents, at: eastern() } });
  return { ok: true, message: choice === "confirm" ? "Confirmed. The booking goes ahead." : "Cancelled. The items are free again. The payment is still recorded: refund it in Sola." };
}

/** When Sola says the card was charged (its entered date, Eastern), else null. */
async function solaTime(fields: Record<string, string>): Promise<Date | null> {
  const raw = String(fields.xEnteredDate ?? fields.xDate ?? "").trim();
  if (!raw) return null;
  const { easternToDate } = await import("@/lib/sola-phonepay");
  return easternToDate(raw);
}

/**
 * Decision 14, the payment side (Nov 30, 2026, 10:47 PM ET): a Sola payment that came in while payments are closed for
 * Shabbes or Yom Tov (the card page was opened before the cut-off; after it, a link refuses to open the card page) is
 * recorded as usual by the caller, never lost. Here every paid day is set to Needs attention with the reason
 * "paid_after_cutoff" (the items stay held; Needs attention always counts in stock), each step is logged (Eastern), and
 * the Owner is emailed once Shabbes / Yom Tov is over (a scheduled send, never during). Returns true when flagged, so
 * the customer gets no "you are all set" message until the Owner confirms.
 */
export async function flagIfPaidAfterCutoff(dayIds: number[], cents: number, fields: Record<string, string>, now = new Date()): Promise<boolean> {
  if (!dayIds.length) return false;
  const t = await solaTime(fields);
  const paidAt = t && !Number.isNaN(t.getTime()) ? t : now;
  const { paymentsClosed } = await import("@/lib/payments-closed");
  const closed = await paymentsClosed(paidAt);
  if (!closed) return false;
  const { inArray } = await import("drizzle-orm");
  const rows = await db.select().from(schema.orders).where(inArray(schema.orders.id, dayIds));
  const flag = rows.filter((o) => o.paidCents > 0 && o.status !== "CANCELLED");
  if (!flag.length) return false;
  const { setOrderStatus, orderNumber } = await import("@/lib/orders");
  const ref = fields.xRefNum || null;
  for (const o of flag) {
    await setOrderStatus(o.id, "NEEDS_ATTENTION", {}, { reason: PAID_AFTER_CUTOFF_REASON });
    await db.insert(schema.auditLog).values({ action: "order.paid_after_cutoff", entityType: "order", entityId: String(o.id), after: { why: `Paid after the ${closed.reason} cut-off: flagged for the Owner's review`, cents, solaRef: ref, paidAt: eastern(paidAt), at: eastern(now) } });
  }
  // the Owner's email, after Shabbes / Yom Tov (the Inbox's scheduled send, as held invoices)
  const { config } = await import("@/lib/config");
  const to = config.adminEmail();
  const num = orderNumber(flag[0].id);
  // Deep check Nov 30 03:00 Z15: written text says "Shabbos" (Abraham, Nov 30, 12:42 AM ET)
  const { writtenShabbos } = await import("@/lib/written-shabbos");
  const subject = writtenShabbos(`Hup Up Attractions: paid after the ${closed.reason} cut-off, order #${num}, please review`);
  const body = writtenShabbos([
    `A customer paid after our ${closed.reason} closing time. Please review before confirming.`,
    "",
    `Order #${num}: $${(cents / 100).toFixed(2)} paid ${eastern(paidAt)}${ref ? ` (Sola reference ${ref})` : ""}.`,
    "The payment is recorded and the items stay held until you confirm or cancel the order in Admin.",
    `${config.baseUrl()}/admin/orders/${flag[0].id}`,
  ].join("\n"));
  // from the cut-off (before candle lighting) until the phone opens again: held, then sent by itself
  const { bookingCutoff } = await import("@/lib/jewish-calendar");
  const { getSettings } = await import("@/lib/settings");
  const st = await getSettings();
  // the phone's own cut-off moment (closing line, Abraham, Dec 1, 2026)
  const cut = bookingCutoff(now, st as never, (await import("@/lib/closing-line")).cutoffMinutesBeforeCandles(st as never));
  const lock = { locked: cut.cut, opensAt: cut.opensAt };
  if (to) {
    if (lock.locked) {
      const sendAt = lock.opensAt ?? new Date(now.getTime() + 25 * 3_600_000);
      await db.insert(schema.inboxDrafts).values({ toAddress: to, subject, body, userId: null, sendAt });
      await (await import("@/lib/wake-flags")).armWake("held-texts", sendAt, { earliest: true }).catch(() => undefined);
      await db.insert(schema.auditLog).values({ action: "order.paid_after_cutoff_email", entityType: "order", entityId: String(flag[0].id), after: { held: true, sendAt: eastern(sendAt), at: eastern(now) } });
    } else {
      const { sendEmail } = await import("@/lib/notify");
      await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("late_payment", to, subject, body).catch(() => null);
      await db.insert(schema.auditLog).values({ action: "order.paid_after_cutoff_email", entityType: "order", entityId: String(flag[0].id), after: { held: false, at: eastern(now) } });
    }
  }
  return true;
}

/**
 * Q19 (Abraham, Dec 1, 2026, 11:05 PM ET): a phone card payment (Sola PhonePay or Stripe) that still finishes after the
 * Shabbos / Yom Tov cut-off is flagged for the Owner's review, the same as a payment-link payment (before the customer's
 * "payment received" messages, which wait for the Owner's Confirm). Only the days that were waiting for it.
 */
export async function flagPhonePaidAfterCutoff(dayIds: number[], cents: number, ref: string | null, paidAt: Date): Promise<boolean> {
  return flagIfPaidAfterCutoff(dayIds, cents, ref ? { xRefNum: ref } : {}, paidAt).catch((e: Error) => {
    console.error("[phone pay] paid after cut-off check failed", e.message);
    return false;
  });
}
