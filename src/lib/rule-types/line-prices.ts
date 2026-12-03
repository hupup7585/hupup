import { sql } from "drizzle-orm";
import { toE164 } from "@/lib/phone";
import { rateRulesOn, rateRuleTargets, type RateContext } from "@/lib/rule-types/rate-rules";

/**
 * Main plan row 24 (WF-28 duration pricing, WF-29 customer price lists; Abraham approved Dec 3, 2026, 1:39 PM ET):
 * two item price rule types, each behind its own Owner switch, both Off by default = today's prices to the cent.
 *
 * - Day and season prices (durationPricingOn, durationPriceRules): one rule a line, a percent of the item's price on a
 *   weekday, in a Chanukah or Chol Hamoed week, or between two dates; with an item name first, only for that item, and
 *   then a dollar price is allowed too:
 *     Sunday = 110%
 *     Chol Hamoed = 120%
 *     2026-12-20 to 2027-01-05 = 90%
 *     Castle Bounce House: Sunday = $160
 * - Customer price lists (customerPriceListsOn, customerPriceList): one price a line for one customer (by phone) and one
 *   item (its exact Catalog name, or # and its item number):
 *     (845) 555-1234: Castle Bounce House = $150
 *     845-555-1234: #12 = 90%
 *
 * Which wins: a customer's own price, else the first matching item line, else the first matching general line. Rules
 * never stack.
 *
 * One price step (Main proof consolidation, Dec 3, 2026): this is the only place item price rules are applied, once a
 * line, in this order, and the first that applies sets the line's price (never two):
 *   1. a customer's own price (customerPriceListsOn);
 *   2. a day and season price (durationPricingOn), including runs of weekdays like "Friday to Sunday" (Main proof 1);
 *   3. a rate rule (rateRulesOn, rate-rules.ts, Main proof 3): item, then category, then template, then general:
 *      hourly, minimum hours, weekly and monthly, fixed, overnight, time of day, ZIP or town, customer type, package.
 * Customer-type prices are rate rules only ("Castle Bounce House: type School = 90%"); Main proof 1's "Type School:"
 * lines in the customer price list were folded into them. Then the hand price, the one offer or discount, delivery
 * and tax follow as today. Laser tag and paddle boat lines keep their own rules (set pools, tiers) and are never changed here.
 * The new price is the line's item price; the one offer or discount, delivery and tax then follow as today.
 *
 * One place each: saved orders (recalcSubtotal in orders.ts, every channel) and New Booking's / the website's live
 * total (quoteBooking in order-pricing.ts), so the price shown is the price charged.
 */

export type LineRuleSettings = Record<string, unknown>;
type Price = { kind: "percent"; value: number } | { kind: "dollars"; cents: number };
type When = { kind: "weekday"; day: number } | { kind: "days"; days: number[] } | { kind: "holiday"; week: "chanukah" | "cholHamoed" } | { kind: "dates"; from: string; to: string };
export type DurationRule = { item: string | null; when: When; price: Price; text: string };
/** One customer (by phone). Customer-type prices are rate rules ("Castle Bounce House: type School = 90%", rate-rules.ts). */
export type CustomerPrice = { phone: string; item: string; price: Price; text: string };

const on = (v: unknown) => v === true || v === "true" || v === "on";
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const realDate = (iso: string) => ISO.test(iso) && new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso;
const PRICE = /^(?:\$\s*(\d{1,6}(?:\.\d{1,2})?)|(\d{1,3}(?:\.\d{1,2})?)\s*%)$/;

function parsePrice(t: string): Price | string {
  const m = PRICE.exec(t.trim());
  if (!m) return "write a percent like 110% or a dollar price like $150";
  if (m[2] !== undefined) {
    const v = Number(m[2]);
    return v > 0 && v <= 300 ? { kind: "percent", value: v } : "the percent must be more than 0 and at most 300";
  }
  const c = Math.round(Number(m[1]) * 100);
  return c > 0 ? { kind: "dollars", cents: c } : "the price must be more than $0";
}

function parseWhen(t: string): When | string {
  const w = t.trim().toLowerCase().replace(/\s+/g, " ");
  const d = DAYS.indexOf(w);
  if (d >= 0) return { kind: "weekday", day: d };
  // Main proof part 1 (WF-121 weekend and weekday prices): a run of weekdays, e.g. "Friday to Sunday", "Monday to Thursday"
  const run = /^([a-z]+) to ([a-z]+)$/.exec(w);
  if (run && DAYS.includes(run[1]) && DAYS.includes(run[2])) {
    const days: number[] = [];
    for (let i = DAYS.indexOf(run[1]); ; i = (i + 1) % 7) {
      days.push(i);
      if (i === DAYS.indexOf(run[2])) break;
    }
    return { kind: "days", days };
  }
  if (w === "chanukah") return { kind: "holiday", week: "chanukah" };
  if (w === "chol hamoed") return { kind: "holiday", week: "cholHamoed" };
  const r = /^(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/.exec(w);
  if (r) {
    if (!realDate(r[1]) || !realDate(r[2])) return "one of the dates is not a real date";
    if (r[2] < r[1]) return "the end date is before the start date";
    return { kind: "dates", from: r[1], to: r[2] };
  }
  return "start with a weekday (Sunday), weekdays (Friday to Sunday), Chanukah, Chol Hamoed or two dates (2026-12-20 to 2027-01-05)";
}

const lines = (raw: unknown) => String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);

/** The Owner's day and season price list, read line by line; a problem names the line. */
export function parseDurationRules(raw: unknown): { rules: DurationRule[]; problem: string | null } {
  const rules: DurationRule[] = [];
  for (const [i, l] of lines(raw).entries()) {
    const eq = l.lastIndexOf("=");
    if (eq < 0) return { rules, problem: `Line ${i + 1}: write when, then = and the price, for example Sunday = 110%.` };
    const left = l.slice(0, eq).trim();
    const colon = left.lastIndexOf(":");
    const item = colon >= 0 ? left.slice(0, colon).trim() : null;
    if (item !== null && !item) return { rules, problem: `Line ${i + 1}: write the item's name before the colon.` };
    const when = parseWhen(colon >= 0 ? left.slice(colon + 1) : left);
    if (typeof when === "string") return { rules, problem: `Line ${i + 1}: ${when}.` };
    const price = parsePrice(l.slice(eq + 1));
    if (typeof price === "string") return { rules, problem: `Line ${i + 1}: ${price}.` };
    if (price.kind === "dollars" && !item) return { rules, problem: `Line ${i + 1}: a dollar price needs the item's name first, for example Castle Bounce House: Sunday = $160.` };
    rules.push({ item, when, price, text: l });
  }
  return { rules, problem: null };
}

/** The Owner's customer price list, read line by line; a problem names the line. */
export function parseCustomerPrices(raw: unknown): { prices: CustomerPrice[]; problem: string | null } {
  const prices: CustomerPrice[] = [];
  for (const [i, l] of lines(raw).entries()) {
    const m = /^([+()\d\s.-]{10,20}):\s*(.+?)\s*=\s*(.+)$/.exec(l);
    const phone = m ? toE164(m[1]) : null;
    if (!m || !phone) return { prices, problem: `Line ${i + 1}: write the customer's phone, a colon, the item and = its price, for example (845) 555-1234: Castle Bounce House = $150.` };
    const price = parsePrice(m[3]);
    if (typeof price === "string") return { prices, problem: `Line ${i + 1}: ${price}.` };
    const item = m[2].trim();
    if (prices.some((p) => p.phone === phone && p.item.toLowerCase() === item.toLowerCase())) return { prices, problem: `Line ${i + 1}: this customer and item are listed twice.` };
    prices.push({ phone, item, price, text: l });
  }
  return { prices, problem: null };
}

export const checkDurationRules = (v: string): string | null => parseDurationRules(v).problem;
export const checkCustomerPrices = (v: string): string | null => parseCustomerPrices(v).problem;

export type RuleLine = { key: number; productId: number; name: string; category: string; qty: number; unitPriceCents: number };
export type RuleContext = { eventDate: string; phone: string | null } & Omit<RateContext, "eventDate">;

/** Laser tag and paddle boats keep their own rules (the same category words as orders.ts categoryRuleKind). */
export const ruleTypesApply = (category: string) => !/laser/i.test(category) && !/paddle/i.test(category);

const itemMatches = (item: string, l: RuleLine) => (/^#\d+$/.test(item) ? Number(item.slice(1)) === l.productId : item.toLowerCase() === l.name.trim().toLowerCase());

function whenMatches(w: When, iso: string, week: () => string | null): boolean {
  if (w.kind === "weekday") return new Date(`${iso}T12:00:00Z`).getUTCDay() === w.day;
  if (w.kind === "days") return w.days.includes(new Date(`${iso}T12:00:00Z`).getUTCDay());
  if (w.kind === "dates") return w.from <= iso && iso <= w.to;
  return week() === w.week;
}

const apply = (p: Price, base: number) => (p.kind === "dollars" ? p.cents : Math.round((base * p.value) / 100));

/**
 * Each line's price under the switched-on rule types, from the line's own price (`unitPriceCents`, today's price).
 * Only lines a rule targets are in the map. Both switches Off (the default): an empty map, so nothing changes.
 * `holidayWeek` is passed in so this stays free of the Jewish calendar import in tests that do not need it.
 */
export function lineRuleTargets(ls: RuleLine[], ctx: RuleContext, s: LineRuleSettings, holidayWeek: (iso: string) => string | null): Map<number, { cents: number; why: string }> {
  const out = new Map<number, { cents: number; why: string }>();
  const customerOn = on(s.customerPriceListsOn);
  const durationOn = on(s.durationPricingOn);
  // Main proof 3 (rateRulesOn, Off by default): hourly, weekly, fixed, minimum hours, overnight, time, area, customer
  // type, category and template prices (rate-rules.ts), after a customer's own price and the day and season prices
  const rated = rateRuleTargets(ls, { ...ctx, eventDate: String(ctx.eventDate ?? "").slice(0, 10) }, s);
  if (!customerOn && !durationOn) return rated;
  const iso = String(ctx.eventDate ?? "").slice(0, 10);
  const phone = toE164(ctx.phone);
  const prices = customerOn && phone ? parseCustomerPrices(s.customerPriceList).prices.filter((p) => p.phone === phone) : [];
  const rules = durationOn && ISO.test(iso) ? parseDurationRules(s.durationPriceRules).rules : [];
  let wk: string | null | undefined;
  const week = () => (wk === undefined ? (wk = holidayWeek(iso)) : wk);
  for (const l of ls) {
    if (!ruleTypesApply(l.category) || l.qty <= 0) continue;
    const own = prices.find((p) => itemMatches(p.item, l));
    if (own) {
      out.set(l.key, { cents: apply(own.price, l.unitPriceCents), why: `Customer price list: ${own.text}` });
      continue;
    }
    const hit = rules.find((r) => r.item !== null && itemMatches(r.item, l) && whenMatches(r.when, iso, week)) ?? rules.find((r) => r.item === null && whenMatches(r.when, iso, week));
    if (hit) out.set(l.key, { cents: apply(hit.price, l.unitPriceCents), why: `Day and season price: ${hit.text}` });
    else if (rated.has(l.key)) out.set(l.key, rated.get(l.key)!);
  }
  return out;
}

async function holidayWeekOf(iso: string): Promise<string | null> {
  return (await import("@/lib/holiday-rentals")).holidayWeek(iso);
}

/** The booking screen's and website's live total (quoteBooking): the same prices a saved order gets. */
export async function quoteLineRules<T extends { id: number; productId: number; qty: number; unitPriceCents: number; category: string }>(ls: T[], name: (productId: number) => string, ctx: RuleContext, s: LineRuleSettings): Promise<T[]> {
  if (!on(s.customerPriceListsOn) && !on(s.durationPricingOn) && !rateRulesOn(s)) return ls; // Off (default): today's lines, untouched
  const wk = await holidayWeekOf(String(ctx.eventDate).slice(0, 10)).catch(() => null);
  if (rateRulesOn(s) && ctx.customerType === undefined) ctx = { ...ctx, customerType: await (await import("@/lib/rule-types/rate-rules")).customerTypeByPhone(ctx.phone).catch(() => null) };
  if (rateRulesOn(s)) ctx = { ...ctx, contentsCents: await (await import("@/lib/rule-types/rate-rules")).contentsPricer((await import("@/lib/db")).db as never, s) };
  const t = lineRuleTargets(ls.map((l) => ({ key: l.id, productId: l.productId, name: name(l.productId), category: l.category, qty: l.qty, unitPriceCents: l.unitPriceCents })), ctx, s, () => wk);
  return ls.map((l) => (t.has(l.id) ? { ...l, unitPriceCents: t.get(l.id)!.cents } : l));
}

type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };
type Kept = Record<string, { base: number; set: number; why: string }>;
const KEYS = ["durationPricingOn", "durationPriceRules", "customerPriceListsOn", "customerPriceList", "rateRulesOn", "rateRules", "extraCategoriesOn", "extraCategories"];
export const ruleRecordKey = (orderId: number) => `rule_prices:order:${orderId}`;

/**
 * A saved order's item lines priced by the rule types (called from recalcSubtotal, after the laser and paddle boat
 * prices, before the hand price and the one offer; never on an order whose prices are frozen, WF-35).
 *
 * So a rule never stacks on itself when the order is priced again, each changed item's price before the rule is kept
 * in app_settings under rule_prices:order:<id> (per item): {base, set, why}. On the next pricing, a line still at the
 * `set` price starts again from `base`; a line whose price was changed by anything else starts from its new price.
 * With both switches Off and nothing kept (every order today): one read, no write.
 */
export async function applyLineRulesInTx(tx: Exec, orderId: number): Promise<void> {
  const key = ruleRecordKey(orderId);
  const rows = (await tx.execute(sql`SELECT key, value FROM app_settings WHERE key IN (${sql.join([...KEYS, key].map((k) => sql`${k}`), sql`, `)})`)).rows as { key: string; value: unknown }[];
  const s: LineRuleSettings = Object.fromEntries(rows.filter((r) => r.key !== key).map((r) => [r.key, r.value]));
  const keptRaw = rows.find((r) => r.key === key)?.value;
  const kept: Kept = keptRaw && typeof keptRaw === "object" ? (keptRaw as Kept) : {};
  if (!on(s.durationPricingOn) && !on(s.customerPriceListsOn) && !rateRulesOn(s) && !Object.keys(kept).length) return;
  const r = await tx.execute(sql`
    SELECT oi.id, oi.product_id, oi.qty, oi.unit_price_cents, p.name, COALESCE(c.name, '') AS cat, o.event_date::text AS d, cu.phone,
      o.pickup_date::text AS pd, o.span_days AS span, o.event_details AS ev, o.delivery_address AS addr, cu.customer_type AS ctype
    FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
    LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN customers cu ON cu.id = o.customer_id
    WHERE oi.order_id = ${orderId} ORDER BY oi.id`);
  const found = r.rows as { id: number; product_id: number; qty: number; unit_price_cents: number; name: string; cat: string; d: string; phone: string | null; pd: string | null; span: number | null; ev: Record<string, string> | null; addr: string | null; ctype: string | null }[];
  const ls: RuleLine[] = found.map((x) => {
    const k = kept[String(x.product_id)];
    const now = Number(x.unit_price_cents);
    return { key: Number(x.id), productId: Number(x.product_id), name: String(x.name ?? ""), category: String(x.cat ?? ""), qty: Number(x.qty), unitPriceCents: k && k.set === now ? k.base : now };
  });
  const day = String(found[0]?.d ?? "").slice(0, 10);
  const wk = ISO.test(day) ? await holidayWeekOf(day).catch(() => null) : null;
  const f0 = found[0];
  const { extraCategoriesOf } = await import("@/lib/extra-categories");
  const xcat = new Map(found.map((x) => [Number(x.product_id), extraCategoriesOf(s, { id: Number(x.product_id), name: String(x.name ?? "") })]));
  const ctx: RuleContext = { eventDate: day, phone: f0?.phone ?? null, pickupDate: f0?.pd ? String(f0.pd).slice(0, 10) : null, spanDays: f0?.span === null || f0?.span === undefined ? null : Number(f0.span), startTime: f0?.ev?.startTime ?? null, endTime: f0?.ev?.endTime ?? null, address: f0?.addr ?? null, customerType: f0?.ctype ?? null, extraCategories: (pid) => xcat.get(pid) ?? [], contentsCents: await (await import("@/lib/rule-types/rate-rules")).contentsPricer(tx as never, s) };
  const targets = lineRuleTargets(ls, ctx, s, () => wk);
  const next: Kept = {};
  for (const [i, l] of ls.entries()) {
    const t = targets.get(l.key);
    const want = t ? t.cents : l.unitPriceCents;
    if (want !== Number(found[i].unit_price_cents)) await tx.execute(sql`UPDATE order_items SET unit_price_cents = ${want} WHERE id = ${l.key}`);
    if (t && t.cents !== l.unitPriceCents) next[String(l.productId)] = { base: l.unitPriceCents, set: t.cents, why: t.why };
  }
  if (Object.keys(next).length) await tx.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${key}, ${JSON.stringify(next)}::jsonb, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`);
  else if (Object.keys(kept).length) await tx.execute(sql`DELETE FROM app_settings WHERE key = ${key}`);
}

/** Staff only (Why This Price and the order page): which rule priced each item of this order, if any. */
export async function lineRuleNotes(tx: Exec, orderId: number): Promise<{ productId: number; base: number; set: number; why: string }[]> {
  const v = ((await tx.execute(sql`SELECT value FROM app_settings WHERE key = ${ruleRecordKey(orderId)} LIMIT 1`)).rows[0] as { value?: unknown } | undefined)?.value;
  if (!v || typeof v !== "object") return [];
  return Object.entries(v as Kept).map(([pid, k]) => ({ productId: Number(pid), base: Number(k.base), set: Number(k.set), why: String(k.why) }));
}
