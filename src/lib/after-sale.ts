/**
 * A530, A533, A538 (msg-other, Dec 3, 2026): three messages after a sale, each with its own switch (Off by default)
 * and the Owner's own words, which stay a draft until the Owner ticks "approved" (a draft is never sent).
 * - survey (A533): some days after pickup, a short "how was it" message with the Owner's survey link ({link}).
 *   Like the review request: an order message, only with order-text consent (text) or to the customer's email.
 * - upsell (A530): some days after a paid order, while the event is still at least 3 days away, a suggestion to add
 *   more. It is promotional: texts go as promotions (promotional consent, quiet hours, the yearly limit, STOP line)
 *   and emails as promotional emails (unsubscribe link, mailing address).
 * - referral (A538): some days after pickup, an invitation to tell friends, with the customer's own code ({code} =
 *   "R" and the customer number). Promotional, like the upsell. Rewards are not given automatically (money stays
 *   with the Owner); the code only lets staff see who sent a new customer
 *   (the customer number after "R").
 * Once per order per kind (audit "aftersale.<kind>"). Never on Shabbos or Yom Tov (the next run sends it).
 * Run by the 3-hourly job "After-sale messages".
 */
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays, todayISO } from "@/lib/dates";

export const AFTER_SALE_KINDS = ["survey", "upsell", "referral"] as const;
export type AfterSaleKind = (typeof AFTER_SALE_KINDS)[number];
const PROMO: Record<AfterSaleKind, boolean> = { survey: false, upsell: true, referral: true };

const int = (v: unknown, d: number, lo: number, hi: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= lo && n <= hi ? n : d;
};

/** The rules for one kind from the settings: on, the final words (null = not approved or a missing link), days, channel. */
export function afterSaleRules(st: Record<string, unknown>, kind: AfterSaleKind) {
  const draft = String(st[`${kind}WordsDraft`] ?? "").trim();
  const approved = st[`${kind}WordsApproved`] === true && Boolean(draft);
  const link = String(st.surveyLink ?? "").trim();
  const words = !approved ? null : kind === "survey" && draft.includes("{link}") ? (link ? draft.split("{link}").join(link) : null) : draft;
  const ch = st[`${kind}Channel`];
  return { on: st[`${kind}On`] === true, words, daysAfter: int(st[`${kind}DaysAfter`], kind === "upsell" ? 2 : 3, 0, 60), channel: (ch === "text" || ch === "both" ? ch : "email") as "text" | "email" | "both" };
}

export const referralCode = (customerId: number) => `R${customerId}`;

async function sentBefore(kind: AfterSaleKind, orderId: number) {
  const r = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = ${`aftersale.${kind}`} AND entity_type = 'order' AND entity_id = ${String(orderId)} LIMIT 1`);
  return r.rows.length > 0;
}

/** Audit (Dec 3, 2026): this kind already went to this customer in the last 14 days (for another order), so a
 * customer with two orders in the window gets it once, not once per run. */
async function sentToCustomerRecently(kind: AfterSaleKind, customerId: number, now: Date) {
  const since = new Date(now.getTime() - 14 * 86400000);
  const r = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = ${`aftersale.${kind}`} AND (after->>'customerId') = ${String(customerId)} AND created_at >= ${since} LIMIT 1`);
  return r.rows.length > 0;
}

async function orderConsent(phone: string | null) {
  if (!phone) return false;
  const c = await import("@/lib/sms-consent");
  if (await c.orderTextsStopped(db, phone)) return false;
  return (await c.consentState(phone)).transactional?.action === "opt_in";
}

/** The orders due for one kind today. */
async function dueOrders(kind: AfterSaleKind, daysAfter: number, today: string) {
  const O = schema.orders;
  if (kind === "upsell") {
    const from = new Date(`${addDays(today, -daysAfter - 3)}T00:00:00Z`);
    const to = new Date(`${addDays(today, -daysAfter + 1)}T00:00:00Z`);
    return db.select().from(O).where(and(eq(O.status, "CONFIRMED" as never), gte(O.createdAt, from), lte(O.createdAt, to), gte(O.eventDate, addDays(today, 3))));
  }
  return db.select().from(O).where(and(eq(O.status, "PICKED_UP" as never), lte(O.pickupDate, addDays(today, -daysAfter)), gte(O.pickupDate, addDays(today, -daysAfter - 3))));
}

export type AfterSaleRun = Record<AfterSaleKind, { skipped?: string; sent: number }>;

export async function runAfterSale(now = new Date()): Promise<AfterSaleRun> {
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const out = {} as AfterSaleRun;
  const { bookingLock } = await import("@/lib/jewish-calendar");
  const locked = bookingLock(now, st as never).locked;
  const today = todayISO(now);
  const notify = await import("@/lib/notify");
  for (const kind of AFTER_SALE_KINDS) {
    const r = afterSaleRules(st, kind);
    if (!r.on) { out[kind] = { skipped: "switch off", sent: 0 }; continue; }
    if (!r.words) { out[kind] = { skipped: "words not approved (or no survey link)", sent: 0 }; continue; }
    if (locked) { out[kind] = { skipped: "Shabbos or Yom Tov", sent: 0 }; continue; }
    let sent = 0;
    const seen = new Set<number>();
    for (const o of await dueOrders(kind, r.daysAfter, today)) {
      if (!o.customerId || seen.has(o.customerId) || (await sentBefore(kind, o.id)) || (await sentToCustomerRecently(kind, o.customerId, now))) continue;
      seen.add(o.customerId);
      const [c] = await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1);
      const words = r.words.split("{code}").join(referralCode(o.customerId));
      const phone = o.textPhone ?? c?.phone ?? null;
      let ok = false;
      if (r.channel !== "email" && phone) {
        // promotions: sendSms with kind "marketing" checks promotional consent, quiet hours and the yearly limit itself
        if (PROMO[kind] || (await orderConsent(phone))) ok = Boolean((await notify.sendSms(phone, words, { kind: PROMO[kind] ? "marketing" : "transactional", event: `aftersale_${kind}`, orderId: o.id, customerId: o.customerId })).sent);
      }
      if (r.channel !== "text" && c?.email) ok = Boolean((await notify.sendEmail(c.email, "Hup Up Attractions", words, [], PROMO[kind] ? { promo: true } : {})).sent) || ok;
      if (ok) {
        sent++;
        await db.insert(schema.auditLog).values({ userId: null, action: `aftersale.${kind}`, entityType: "order", entityId: String(o.id), after: { customerId: o.customerId, channel: r.channel } });
      }
    }
    out[kind] = { sent };
  }
  return out;
}

