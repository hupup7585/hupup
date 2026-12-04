import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays, todayISO } from "@/lib/dates";
import { approvedWords, type NewPlanWordGroup } from "@/lib/draft-words";

/**
 * After-sale messages (A530, A533, A538; built around Abraham's open question, Dec 4, 2026). Three automatic messages,
 * each with its own switch (all Off = nothing is sent, as today) and its own words, which stay a draft until Abraham
 * approves every line on Settings, New Plan Words (a draft is never sent).
 * - survey: some days after pickup, a short "how was it" message with the Owner's survey link ({link}). An order
 *   message: only to customers who agreed to order texts (also by email), as the review request.
 * - upsell: some days after a booking, while the event is still at least 3 days away, a suggestion to add the add-on
 *   the Owner's offer rules ("Item = Add-on", Marketing page) give for the order's items ({item}, {addon}); no rule,
 *   no message. Promotional: texts go as promotions (promotional consent, quiet hours, the yearly limit and STOP line
 *   are checked by the text sender), emails as promotional emails.
 * - referral: some days after pickup, an invitation to tell friends with the customer's code ({code} = "R" and the
 *   customer number). Promotional, as the upsell. No reward is given automatically.
 * Once per order per kind, and at most once per customer per kind in 14 days. Never on Shabbos or Yom Tov (the next
 * run sends it). The Owner's option rules and a paused order's messages apply, as for the review request.
 * record: auditLog "aftersale.<kind>" on the order. Run by the 3-hourly job "After-sale messages".
 */
export const AFTER_SALE_KINDS = ["survey", "upsell", "referral"] as const;
export type AfterSaleKind = (typeof AFTER_SALE_KINDS)[number];
const PROMO: Record<AfterSaleKind, boolean> = { survey: false, upsell: true, referral: true };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
export const afterSaleGroup = (k: AfterSaleKind) => `afterSale${cap(k)}` as NewPlanWordGroup;
const DEFAULT_DAYS: Record<AfterSaleKind, number> = { survey: 3, upsell: 2, referral: 3 };
export const SAME_CUSTOMER_DAYS = 14;

type St = Record<string, unknown>;
const int = (v: unknown, d: number, lo: number, hi: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= lo && n <= hi && String(v ?? "").trim() !== "" ? n : d;
};

export type AfterSaleRules = { on: boolean; subject: string | null; words: string | null; why: string | null; daysAfter: number; channel: "text" | "email" | "both" };

/** One kind's rules from the settings. words is null (with the reason) while the words are not approved or the survey has no link. */
export function afterSaleRules(st: St, kind: AfterSaleKind): AfterSaleRules {
  const K = `afterSale${cap(kind)}`;
  const ch = st[`${K}Channel`];
  const base = { on: st[`${K}On`] === true, daysAfter: int(st[`${K}DaysAfter`], DEFAULT_DAYS[kind], 0, 60), channel: (ch === "text" || ch === "both" ? ch : "email") as AfterSaleRules["channel"] };
  const w = approvedWords(afterSaleGroup(kind), st) as { subject: string; message: string } | null;
  if (!w) return { ...base, subject: null, words: null, why: "words not approved" };
  let words = w.message;
  if (kind === "survey" && words.includes("{link}")) {
    const link = String(st.afterSaleSurveyLink ?? "").trim();
    if (!link) return { ...base, subject: null, words: null, why: "no survey link" };
    words = words.split("{link}").join(link);
  }
  return { ...base, subject: w.subject, words, why: null };
}

export const referralCode = (customerId: number) => `R${customerId}`;

/** The words for one order: {code} for the customer, {item} and {addon} from the offer rules (null = no add-on to suggest). */
export async function wordsForOrder(kind: AfterSaleKind, words: string, order: { id: number; customerId: number }, st: St): Promise<string | null> {
  let out = words.split("{code}").join(referralCode(order.customerId));
  if (kind === "upsell") {
    const [s] = await (await import("@/lib/marketing-extras")).upsellForOrder(order.id, st as never);
    if (!s) return null;
    out = out.split("{item}").join(s.item).split("{addon}").join(s.addon);
  }
  return out;
}

/** Sent (or held to send later) or refused before: either way this order is not tried again. */
async function sentBefore(kind: AfterSaleKind, orderId: number) {
  const r = await db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(inArray(schema.auditLog.action, [`aftersale.${kind}`, `aftersale.${kind}_not_sent`]), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId)))).limit(1);
  return r.length > 0;
}

async function sentToCustomerRecently(kind: AfterSaleKind, customerId: number, now: Date) {
  const since = new Date(now.getTime() - SAME_CUSTOMER_DAYS * 86400000);
  const r = await db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, `aftersale.${kind}`), sql`(${schema.auditLog.after}->>'customerId') = ${String(customerId)}`, gte(schema.auditLog.createdAt, since))).limit(1);
  return r.length > 0;
}

async function orderConsent(phone: string | null) {
  if (!phone) return false;
  const c = await import("@/lib/sms-consent");
  if (await c.orderTextsStopped(db, phone)) return false;
  return (await c.consentState(phone)).transactional?.action === "opt_in";
}

/** The orders due for one kind today (a window of 3 more days, so a Shabbos or Yom Tov in between still sends it). */
async function dueOrders(kind: AfterSaleKind, daysAfter: number, today: string) {
  const O = schema.orders;
  if (kind === "upsell") {
    const from = new Date(`${addDays(today, -daysAfter - 3)}T00:00:00Z`);
    const to = new Date(`${addDays(today, -daysAfter + 1)}T00:00:00Z`);
    return db.select().from(O).where(and(eq(O.status, "CONFIRMED" as never), gte(O.createdAt, from), lte(O.createdAt, to), gte(O.eventDate, addDays(today, 3))));
  }
  return db.select().from(O).where(and(eq(O.status, "PICKED_UP" as never), lte(O.pickupDate, addDays(today, -daysAfter)), gte(O.pickupDate, addDays(today, -daysAfter - 3))));
}

export type AfterSaleRun = Record<AfterSaleKind, { skipped?: string; sent: number; due: number[] }>;

/**
 * Sends what is due (or, with dryRun, only lists the order ids that would get it: the Owner's preview, nothing sent
 * and nothing recorded).
 */
export async function runAfterSale(now = new Date(), opts: { dryRun?: boolean } = {}): Promise<AfterSaleRun> {
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as St;
  const out = {} as AfterSaleRun;
  const { bookingLock } = await import("@/lib/jewish-calendar");
  const locked = bookingLock(now, st as never).locked;
  const today = todayISO(now);
  const notify = await import("@/lib/notify");
  const so = await import("@/lib/setting-options");
  for (const kind of AFTER_SALE_KINDS) {
    const r = afterSaleRules(st, kind);
    if (!r.on && !opts.dryRun) { out[kind] = { skipped: "switch off", sent: 0, due: [] }; continue; }
    if (!r.words && !opts.dryRun) { out[kind] = { skipped: r.why ?? "words not approved", sent: 0, due: [] }; continue; }
    if (locked && !opts.dryRun) { out[kind] = { skipped: "Shabbos or Yom Tov", sent: 0, due: [] }; continue; }
    let sent = 0;
    const due: number[] = [];
    const seen = new Set<number>();
    for (const o of await dueOrders(kind, r.daysAfter, today)) {
      if (!o.customerId || seen.has(o.customerId) || (await sentBefore(kind, o.id)) || (await sentToCustomerRecently(kind, o.customerId, now))) continue;
      // the Owner's option rules for this order (a customer, item or category can be left out)
      const rr = afterSaleRules(so.applyOptionRules(st, await so.orderContext(o.id, "admin")) as St, kind);
      if (!opts.dryRun && (!rr.on || !rr.words)) continue;
      const draftOrWords = rr.words ?? "{item}{addon}";
      const words = await wordsForOrder(kind, draftOrWords, { id: o.id, customerId: o.customerId }, st);
      if (words === null) continue; // no add-on to suggest for these items
      const [c] = await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1);
      const phone = o.textPhone ?? c?.phone ?? null;
      if (!PROMO[kind] && !(await orderConsent(phone))) continue; // an order message: only with order-text consent
      seen.add(o.customerId);
      if (opts.dryRun) { due.push(o.id); continue; }
      if (await (await import("@/lib/message-pause")).skipPaused(st, o.id, `after_sale_${kind}`)) continue;
      let ok = false;
      let held = false;
      const refused: string[] = [];
      // promotions: the text sender checks promotional consent, quiet hours and the yearly limit itself
      if (rr.channel !== "email" && phone) {
        const t = await notify.sendSms(phone, words, { kind: PROMO[kind] ? "marketing" : "transactional", event: `aftersale_${kind}`, orderId: o.id, customerId: o.customerId });
        // Admin deep audit (Dec 4, 2026): a text held for quiet hours is sent later by the held-texts run, so it counts as
        // sent (a second run would hold a second copy); any other refusal is recorded once and the order is not tried again
        if (t.sent) ok = true;
        else if (t.blocked === "quiet_hours") held = true;
        else if (t.blocked) refused.push(t.blocked);
      }
      if (rr.channel !== "text" && c?.email) {
        const e = await notify.sendEmail(c.email, rr.subject!, words, [], PROMO[kind] ? { promo: true } : {});
        if (e.sent) ok = true;
        else if (/unsubscribed/i.test(String(e.error ?? ""))) refused.push("unsubscribed");
      }
      if (ok || held) {
        sent++;
        due.push(o.id);
        await db.insert(schema.auditLog).values({ userId: null, action: `aftersale.${kind}`, entityType: "order", entityId: String(o.id), after: { customerId: o.customerId, channel: rr.channel, ...(held && !ok ? { held: true } : {}) } });
      } else if (refused.length) {
        await db.insert(schema.auditLog).values({ userId: null, action: `aftersale.${kind}_not_sent`, entityType: "order", entityId: String(o.id), after: { customerId: o.customerId, channel: rr.channel, refused } });
      }
    }
    out[kind] = { sent, due, ...(opts.dryRun && !r.on ? { skipped: "switch off" } : opts.dryRun && !r.words ? { skipped: r.why ?? "words not approved" } : {}) };
  }
  return out;
}

/** The last messages sent, for the Owner's page. */
export async function recentAfterSale(limit = 30) {
  return db.select().from(schema.auditLog).where(and(sql`${schema.auditLog.action} LIKE 'aftersale.%'`, sql`${schema.auditLog.action} NOT LIKE '%_not_sent'`)).orderBy(sql`${schema.auditLog.createdAt} DESC`).limit(limit);
}
