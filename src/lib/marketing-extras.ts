import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { todayISO } from "@/lib/dates";

/**
 * New plan, Abraham's list of Dec 3, 2026 (Admin, marketing), each behind its own switch (all Off = today). Staff
 * side only: nothing here sends anything or shows anything to a customer.
 * - A528 campaignFiltersOn: a preview list (count and names) of promotion sign-ups matching filters. Sending stays
 *   with the approved campaign flow, unchanged.
 * - A530 upsellAfterBookingOn / A531 upsellAtCheckoutOn: the Owner's offer rules (upsellRules, "Item = Add-on") and a
 *   staff preview with DRAFT words (waits for Abraham's OK; never sent or shown on the website).
 * - A533 customerSurveyOn: survey questions (Abraham's approved words); staff write down the answers a customer gives by phone
 *   (staff_entries "mkt_survey").
 * - A538 referralRewardsOn: who referred whom (customer page, Referred By) and the reward marked as given
 *   (staff_entries "mkt_referral_reward"; a record only, no money moves).
 * - A542 pastCustomerPromoOn: a suggested percent off for customers with enough past orders, shown to staff only;
 *   staff apply it themselves with Add Discount. Never automatic.
 */
type St = Record<string, unknown> | null | undefined;
type Who = { userId: number | null; role: string };
const on = (st: St, k: string) => st?.[k] === true;
export const campaignFiltersOn = (st: St) => on(st, "campaignFiltersOn");
export const upsellAfterBookingOn = (st: St) => on(st, "upsellAfterBookingOn");
export const upsellAtCheckoutOn = (st: St) => on(st, "upsellAtCheckoutOn");
export const customerSurveyOn = (st: St) => on(st, "customerSurveyOn");
export const referralRewardsOn = (st: St) => on(st, "referralRewardsOn");
export const pastCustomerPromoOn = (st: St) => on(st, "pastCustomerPromoOn");
export const anyMarketingOn = (st: St) => [campaignFiltersOn, upsellAfterBookingOn, upsellAtCheckoutOn, customerSurveyOn, referralRewardsOn].some((f) => f(st));

export class MarketingError extends Error {}
const isOffice = (w: Who) => w.role === "owner" || w.role === "secretary";
const int = (v: unknown, d: number) => {
  const n = Number(v);
  return Number.isInteger(n) ? n : d;
};

/* ---------------- A528 filters (preview only) ---------------- */

export type PromoFilter = { from?: string; to?: string; productId?: number; tag?: string; type?: "" | "past" | "repeat" | "never" };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Promotion sign-ups (not stopped, not test) matching every filter given. Names only for staff; nothing is sent. */
export async function filterPromoCustomers(f: PromoFilter): Promise<{ count: number; people: { customerId: number; name: string | null }[] }> {
  const c = schema.customers;
  let people = await db
    .select({ customerId: c.id, name: c.name })
    .from(c)
    .where(and(eq(c.marketingOptIn, true), eq(c.smsOptOut, false), eq(c.isTest, false), isNotNull(c.phone)))
    .orderBy(c.name);
  const keep = (ids: Set<number>) => (people = people.filter((p) => ids.has(p.customerId)));
  const o = schema.orders;
  const live = inArray(o.status, ["CONFIRMED", "DELIVERED", "PICKED_UP", "PENDING_PAYMENT", "NEEDS_ATTENTION"]);
  if ((f.from && ISO.test(f.from)) || (f.to && ISO.test(f.to)) || f.productId) {
    const conds = [live, isNotNull(o.customerId)];
    if (f.from && ISO.test(f.from)) conds.push(sql`${o.eventDate} >= ${f.from}`);
    if (f.to && ISO.test(f.to)) conds.push(sql`${o.eventDate} <= ${f.to}`);
    if (f.productId) conds.push(sql`exists (select 1 from order_items oi where oi.order_id = ${o.id} and oi.product_id = ${f.productId})`);
    keep(new Set((await db.select({ id: o.customerId }).from(o).where(and(...conds))).map((r) => r.id!)));
  }
  if (f.tag) keep(new Set((await db.select({ id: schema.customerProfiles.customerId }).from(schema.customerProfiles).where(sql`${schema.customerProfiles.tags} ? ${f.tag}`)).map((r) => r.id)));
  if (f.type) {
    const counts = new Map((await db.select({ id: o.customerId, n: sql<number>`count(*)::int` }).from(o).where(and(live, isNotNull(o.customerId))).groupBy(o.customerId)).map((r) => [r.id!, Number(r.n)]));
    people = people.filter((p) => {
      const n = counts.get(p.customerId) ?? 0;
      return f.type === "never" ? n === 0 : f.type === "repeat" ? n >= 2 : n >= 1;
    });
  }
  return { count: people.length, people: people.slice(0, 500) };
}

/* ---------------- A530 / A531 offer rules (draft words) ---------------- */

/** Draft, waits for Abraham's OK. Never sent or shown to customers. */
export const UPSELL_AFTER_BOOKING_DRAFT = "Thank you for booking with Hup Up Attractions! Many customers who rent the {item} also add the {addon}. Would you like us to add it to your order?";
/** Draft, waits for Abraham's OK. Never shown on the website. */
export const UPSELL_AT_CHECKOUT_DRAFT = "Add the {addon} to go with your {item}?";

export type UpsellRule = { item: string; addon: string };
export function upsellRules(st: St): UpsellRule[] {
  return String(st?.upsellRules ?? "")
    .split(/\r?\n/)
    .map((l) => l.split("="))
    .filter((p) => p.length === 2 && p[0].trim() && p[1].trim())
    .map(([item, addon]) => ({ item: item.trim(), addon: addon.trim() }))
    .slice(0, 50);
}
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The add-ons the rules suggest for these item names, leaving out ones already chosen. */
export function suggestAddons(itemNames: string[], rules: UpsellRule[]): UpsellRule[] {
  return rules.filter((r) => itemNames.some((n) => same(n, r.item)) && !itemNames.some((n) => same(n, r.addon)));
}
export const draftWords = (draft: string, r: UpsellRule) => draft.replace("{item}", r.item).replace("{addon}", r.addon);
/** Admin deep audit (Dec 4, 2026): the words for the staff previews, editable on Settings, New Plan Words: the approved
 *  copy once approved, else the draft (the after-booking line is the after-sale add-on suggestion's words). */
export function upsellPreviewWords(st: St, which: "afterBooking" | "atCheckout"): { words: string; approved: boolean } {
  const [d, a, dflt] = which === "afterBooking" ? ["afterSaleUpsellMessageWordsDraft", "afterSaleUpsellMessageWords", UPSELL_AFTER_BOOKING_DRAFT] : ["upsellCheckoutLineWordsDraft", "upsellCheckoutLineWords", UPSELL_AT_CHECKOUT_DRAFT];
  const approved = String(st?.[a] ?? "").trim();
  return approved ? { words: approved, approved: true } : { words: String(st?.[d] ?? "").trim() || dflt, approved: false };
}

/** A530: the suggestions for an order's items (staff preview). */
export async function upsellForOrder(orderId: number, st: St) {
  const names = (await db.select({ name: schema.products.name }).from(schema.orderItems).innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId)).where(eq(schema.orderItems.orderId, orderId))).map((r) => r.name);
  return suggestAddons(names, upsellRules(st));
}

/* ---------------- A533 survey by phone ---------------- */

/** The survey answers kept (one 1 to 5 score each). The questions staff read are Abraham's approved words on Settings,
 * New Plan Words (group "survey"); until every question is approved the form does not show and nothing is saved
 * (Admin deep audit, Dec 4, 2026). */
export const SURVEY_KEYS = ["service", "experience", "item"] as const;

/** Staff write down the answers given by phone. record: staff_entries "mkt_survey" and auditLog "marketing.survey". */
export async function recordSurvey(orderId: number, answers: Record<string, unknown>, comment: string, who: Who) {
  if (!isOffice(who)) throw new MarketingError("Only the Owner or the Secretary can write down survey answers.");
  if (!(await import("@/lib/draft-words")).approvedWords("survey", (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>)) throw new MarketingError("The survey questions wait for Abraham's approval on Settings, New Plan Words.");
  const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new MarketingError("Order not found.");
  const data: Record<string, unknown> = {};
  for (const k of SURVEY_KEYS) {
    const n = Number(answers[k]);
    if (!Number.isInteger(n) || n < 1 || n > 5) throw new MarketingError("Choose 1 to 5 for each question.");
    data[k] = n;
  }
  const note = String(comment ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
  if (/[<>]/.test(note)) throw new MarketingError("Plain words only (no < or >).");
  data.comment = note;
  const [r] = await db.insert(schema.staffEntries).values({ kind: "mkt_survey", userId: who.userId, orderId, data } as typeof schema.staffEntries.$inferInsert).returning({ id: schema.staffEntries.id });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "marketing.survey", entityType: "order", entityId: String(orderId), after: data });
  return r.id;
}

export async function surveys(limit = 100) {
  const rows = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "mkt_survey"), eq(schema.staffEntries.status, "open"))).orderBy(desc(schema.staffEntries.createdAt)).limit(limit);
  const avg = (k: string) => (rows.length ? Math.round((rows.reduce((t, r) => t + Number(r.data[k] ?? 0), 0) / rows.length) * 10) / 10 : null);
  return { rows, averages: Object.fromEntries(SURVEY_KEYS.map((k) => [k, avg(k)])) as Record<string, number | null> };
}

/* ---------------- A538 referrals ---------------- */

export async function referrals() {
  const p = schema.customerProfiles;
  const rows = await db
    .select({ customerId: p.customerId, referredBy: p.referredBy, name: schema.customers.name })
    .from(p)
    .innerJoin(schema.customers, eq(schema.customers.id, p.customerId))
    .where(and(isNotNull(p.referredBy), sql`trim(${p.referredBy}) <> ''`))
    .orderBy(p.referredBy);
  const given = await db.select().from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "mkt_referral_reward"), eq(schema.staffEntries.status, "open")));
  const byCustomer = new Map(given.map((g) => [Number(g.data.customerId), g]));
  return rows.map((r) => ({ ...r, reward: byCustomer.get(r.customerId) ?? null }));
}

/** Mark the Owner's reward as given for one referred customer (once). A record only; no money moves. record: staff_entries "mkt_referral_reward" and auditLog "marketing.referral_reward". */
export async function markRewardGiven(customerId: number, note: string, st: St, who: Who) {
  if (!isOffice(who)) throw new MarketingError("Only the Owner or the Secretary can mark a reward.");
  const [p] = await db.select().from(schema.customerProfiles).where(eq(schema.customerProfiles.customerId, customerId)).limit(1);
  if (!p?.referredBy?.trim()) throw new MarketingError("This customer has no Referred By.");
  const done = await db.select({ id: schema.staffEntries.id }).from(schema.staffEntries).where(and(eq(schema.staffEntries.kind, "mkt_referral_reward"), eq(schema.staffEntries.status, "open"), sql`(${schema.staffEntries.data}->>'customerId')::int = ${customerId}`)).limit(1);
  if (done.length) throw new MarketingError("The reward for this referral is already marked as given.");
  const clean = String(note ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (/[<>]/.test(clean)) throw new MarketingError("Plain words only (no < or >).");
  const data = { customerId, referredBy: p.referredBy.trim(), rewardDollars: Math.max(0, int(st?.referralRewardDollars, 0)), note: clean };
  await db.insert(schema.staffEntries).values({ kind: "mkt_referral_reward", userId: who.userId, data } as typeof schema.staffEntries.$inferInsert);
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "marketing.referral_reward", entityType: "customer", entityId: String(customerId), after: data });
}

/* ---------------- A542 past customers ---------------- */

/** The suggestion for staff, or null (always null while the switch is Off). Never applied by itself. */
export async function pastCustomerSuggestion(customerId: number | null | undefined, st: St, exceptOrderId?: number, today = todayISO()): Promise<{ pastOrders: number; percent: number } | null> {
  if (!pastCustomerPromoOn(st) || !customerId) return null;
  const o = schema.orders;
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(o)
    .where(and(eq(o.customerId, customerId), sql`${o.id} <> ${exceptOrderId ?? 0}`, sql`(${o.status} in ('DELIVERED','PICKED_UP') or (${o.status} = 'CONFIRMED' and ${o.eventDate} < ${today}))`));
  const n = Number(r?.n ?? 0);
  const min = Math.max(1, int(st?.pastCustomerMinOrders, 3));
  const percent = Math.min(50, Math.max(1, int(st?.pastCustomerPercent, 10)));
  return n >= min ? { pastOrders: n, percent } : null;
}
