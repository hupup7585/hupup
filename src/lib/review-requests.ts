import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays, todayISO } from "@/lib/dates";

/**
 * Review requests after pickup (deep check A-20, Abraham, Dec 2, 2026, 8:40 PM ET). Off by default (reviewAskOn).
 * - Some days after Picked up (reviewDaysAfter, 1 to start), one text (or email) asking for a Google review, with the
 *   link from Settings ({link} in the words is replaced by reviewLink).
 * - Only the Owner's approved words (reviewWordsApproved); a draft is never sent.
 * - Only to customers with order-text consent (a recorded yes, and no STOP), also when sent by email.
 * - Once per customer per reviewEveryMonths months (6 to start). Never on Shabbos or Yom Tov: the next run sends it.
 * Each request is logged (review.asked on the customer). Run by the 3-hourly job.
 */
export type ReviewSettings = Record<string, unknown>;
const int = (v: unknown, d: number, lo: number, hi: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= lo && n <= hi ? n : d;
};
export function reviewRules(st: ReviewSettings) {
  const draft = String(st.reviewWordsDraft ?? "").trim();
  const link = String(st.reviewLink ?? "").trim();
  const approved = st.reviewWordsApproved === true && Boolean(draft);
  const words = approved ? (draft.includes("{link}") ? (link ? draft.split("{link}").join(link) : null) : draft) : null;
  const ch = st.reviewChannel;
  return { on: st.reviewAskOn === true, words, daysAfter: int(st.reviewDaysAfter, 1, 0, 30), months: int(st.reviewEveryMonths, 6, 1, 60), channel: ch === "email" || ch === "both" ? ch : "text" };
}

async function hasOrderTextConsent(phone: string | null): Promise<boolean> {
  if (!phone) return false;
  const c = await import("@/lib/sms-consent");
  if (await c.orderTextsStopped(db, phone)) return false;
  return (await c.consentState(phone)).transactional?.action === "opt_in";
}

async function askedWithin(customerId: number, months: number, now: Date): Promise<boolean> {
  const since = new Date(now);
  since.setMonth(since.getMonth() - months);
  const r = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = 'review.asked' AND entity_type = 'customer' AND entity_id = ${String(customerId)} AND created_at >= ${since.toISOString()}::timestamptz LIMIT 1`);
  return r.rows.length > 0;
}

async function triedBefore(orderId: number): Promise<boolean> {
  const r = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = 'review.not_sent' AND entity_type = 'order' AND entity_id = ${String(orderId)} LIMIT 1`);
  return r.rows.length > 0;
}

export type ReviewRun = { skipped?: string; sent: number; checked: number };

export async function runReviewRequests(now = new Date()): Promise<ReviewRun> {
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as ReviewSettings;
  const r = reviewRules(st);
  if (!r.on) return { skipped: "switch off", sent: 0, checked: 0 };
  if (!r.words) return { skipped: "words not approved (or no review link)", sent: 0, checked: 0 };
  const { bookingLock } = await import("@/lib/jewish-calendar");
  if (bookingLock(now, st as never).locked) return { skipped: "Shabbos or Yom Tov", sent: 0, checked: 0 };
  const today = todayISO(now);
  const O = schema.orders;
  // picked up reviewDaysAfter days ago (up to 3 days later, so a Shabbos in between still sends it)
  const orders = await db.select().from(O).where(and(eq(O.status, "PICKED_UP" as never), lte(O.pickupDate, addDays(today, -r.daysAfter)), gte(O.pickupDate, addDays(today, -r.daysAfter - 3))));
  const notify = await import("@/lib/notify");
  let sent = 0;
  let checked = 0;
  const done = new Set<number>();
  for (const o of orders) {
    if (!o.customerId || done.has(o.customerId)) continue;
    checked++;
    // audit Dec 4 (Other): the order's own skips (option rules, a paused order) leave the customer's other picked-up
    // order free to ask; the customer is marked done only from the customer checks on
    // deep check addendum: the Owner's option rules for this order (a customer, item or category can be left out or
    // given other words' timing); the run itself still needs the switch on
    const so = await import("@/lib/setting-options");
    const rr = reviewRules(so.applyOptionRules(st as unknown as Record<string, unknown>, await so.orderContext(o.id, "admin")) as unknown as ReviewSettings);
    if (!rr.on || !rr.words) continue;
    // new plan CR-20-2 (messagePauseOn, Off): automatic messages paused on this order
    if (await (await import("@/lib/message-pause")).skipPaused(st as unknown as Record<string, unknown>, o.id, "review_request")) continue;
    done.add(o.customerId);
    if (await askedWithin(o.customerId, rr.months, now)) continue;
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1);
    const phone = o.textPhone ?? c?.phone ?? null;
    if (!(await hasOrderTextConsent(phone))) continue;
    // Admin deep audit (Dec 4, 2026): an order whose request was refused once (texting not active, opted out) is not
    // tried again every 3 hours; a held text counts as asked (the held-texts run sends it)
    if (await triedBefore(o.id)) continue;
    let ok = false;
    const refused: string[] = [];
    if (rr.channel !== "email" && phone) {
      const t = await notify.sendSms(phone, rr.words, { kind: "transactional", event: "review_request", orderId: o.id, customerId: o.customerId });
      if (t.sent || t.blocked === "quiet_hours") ok = true;
      else if (t.blocked) refused.push(t.blocked);
    }
    if (rr.channel !== "text" && c?.email) ok = Boolean((await notify.sendEmail(c.email, "Hup Up Attractions", rr.words)).sent) || ok;
    if (ok) {
      sent++;
      await db.insert(schema.auditLog).values({ userId: null, action: "review.asked", entityType: "customer", entityId: String(o.customerId), after: { orderId: o.id, channel: rr.channel } });
    } else if (refused.length) {
      await db.insert(schema.auditLog).values({ userId: null, action: "review.not_sent", entityType: "order", entityId: String(o.id), after: { customerId: o.customerId, channel: rr.channel, refused } });
    }
  }
  return { sent, checked };
}
