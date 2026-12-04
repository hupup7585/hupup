import { toE164 } from "@/lib/phone";

/**
 * Main proof 3 (Dec 3, 2026; checklist A110, A112, A114-A117, A121, A122, A124, A193): more ways to price an item,
 * behind the Owner's switch rateRulesOn (Off by default = today's prices to the cent). The rules are the setting
 * rateRules, one a line, read by the same price step as the day and season prices (line-prices.ts), so the phone, the
 * website, New Booking and every saved order get the same price.
 *
 *   Castle Bounce House: hour = $40                      hourly rate: $40 x the rental hours (A110)
 *   Castle Bounce House: min 3 hours = $150              a minimum block covering the first 3 hours (A116) ...
 *   Castle Bounce House: extra hour = $40                ... then each extra hour, or "extra half hour = $20"
 *   Castle Bounce House: week = $500                     each full 7 days; "month = $1500" each full 30 days; the rest
 *                                                        of the days at the item's own price (A112)
 *   Castle Bounce House: fixed = $200                    one price whatever the length (A115)
 *   Castle Bounce House: overnight = +$50                the pickup day is after the event day (A117)
 *   time 5:00 PM-11:00 PM = 120%                         the rental starts in that time (A121)
 *   zip 10950 = 110%   /   town Monroe = 95%             the event address (A122)
 *   type School = 90%                                    the customer's type (Customers, customerTypes) (A124)
 *   category Water Slides: fixed = $250                  every item in that category (A193)
 *   Party Pack: contents = 100%                          a package priced by its items' Catalog prices (A242); 90% =
 *                                                        below the sum of its items (A241) (packagesOn)
 *   template Weekly Bounce: week = 80%                   a pricing structure kept once ... (A114)
 *   Castle Bounce House: use Weekly Bounce               ... and applied to many items
 *
 * A price is a dollar price ($150), a percent of the item's own price (110%), or an amount added to it (+$50).
 * Which wins: the first matching line for the item itself, else its category, else its templates, else a general line
 * (no target). Rules never stack, and a customer's own price or a day and season price (line-prices.ts) wins over
 * these. Hourly and time rules need Rental Starts / Rental Ends on the order (event details); without them they do not
 * apply. Laser tag and paddle boats keep their own rules and are never changed here.
 */

export type RateKind = "contents" | "hour" | "min" | "extraHour" | "extraHalf" | "week" | "month" | "fixed" | "overnight" | "time" | "zip" | "town" | "type";
type Price = { kind: "dollars"; cents: number } | { kind: "percent"; value: number } | { kind: "add"; cents: number };
type Target = { kind: "item"; name: string } | { kind: "category"; name: string } | { kind: "template"; name: string } | null;
export type RateRule = { target: Target; kind: RateKind; n: number; from: number; to: number; match: string; price: Price; text: string };
export type RateRules = { rules: RateRule[]; uses: Map<string, string[]> };

const on = (v: unknown) => v === true || v === "true" || v === "on";
export const rateRulesOn = (s: Record<string, unknown> | null | undefined) => on(s?.rateRulesOn);

function parsePrice(t: string): Price | string {
  const m = /^(\+)?\s*\$\s*(\d{1,6}(?:\.\d{1,2})?)$|^(\d{1,3}(?:\.\d{1,2})?)\s*%$/.exec(t.trim());
  if (!m) return "write a dollar price like $150, a percent like 110% or an amount added like +$50";
  if (m[3] !== undefined) {
    const v = Number(m[3]);
    return v > 0 && v <= 300 ? { kind: "percent", value: v } : "the percent must be more than 0 and at most 300";
  }
  const c = Math.round(Number(m[2]) * 100);
  if (m[1]) return c > 0 ? { kind: "add", cents: c } : "the amount added must be more than $0";
  return c > 0 ? { kind: "dollars", cents: c } : "the price must be more than $0";
}

/** "9:00 AM", "17:30", "5pm" -> minutes after midnight, or null. */
export function clock(v: string): number | null {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?\s*$/i.exec(v);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3].toLowerCase() === "p" ? 12 : 0);
  } else if (h > 23) return null;
  return h * 60 + min;
}

function parseKind(w0: string): Omit<RateRule, "target" | "price" | "text"> | string {
  const w = w0.trim().toLowerCase().replace(/\s+/g, " ");
  const base = { n: 0, from: 0, to: 0, match: "" };
  if (w === "hour") return { ...base, kind: "hour" };
  if (w === "extra hour") return { ...base, kind: "extraHour" };
  if (w === "extra half hour") return { ...base, kind: "extraHalf" };
  if (w === "week") return { ...base, kind: "week" };
  if (w === "month") return { ...base, kind: "month" };
  if (w === "fixed") return { ...base, kind: "fixed" };
  if (w === "contents") return { ...base, kind: "contents" };
  if (w === "overnight") return { ...base, kind: "overnight" };
  const min = /^min(?:imum)? (\d{1,2}) hours?$/.exec(w);
  if (min) return Number(min[1]) > 0 ? { ...base, kind: "min", n: Number(min[1]) } : "the minimum must be at least 1 hour";
  const t = /^time (.+?)\s*-\s*(.+)$/.exec(w);
  if (t) {
    const from = clock(t[1]);
    const to = clock(t[2]);
    if (from === null || to === null) return "write the time like time 5:00 PM-11:00 PM";
    if (to <= from) return "the end time is before the start time";
    return { ...base, kind: "time", from, to };
  }
  const z = /^zip (\d{5})$/.exec(w);
  if (z) return { ...base, kind: "zip", match: z[1] };
  const town = /^town (.+)$/.exec(w);
  if (town) return { ...base, kind: "town", match: town[1].trim() };
  const ty = /^type (.+)$/.exec(w);
  if (ty) return { ...base, kind: "type", match: ty[1].trim() };
  return "start with hour, min 3 hours, extra hour, extra half hour, week, month, fixed, overnight, time 5:00 PM-11:00 PM, zip 10950, town Monroe or type School";
}

const lines = (raw: unknown) => String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
const NEEDS_TARGET: RateKind[] = ["contents", "hour", "min", "extraHour", "extraHalf", "week", "month", "fixed"];

/** The Owner's rate rules, read line by line; a problem names the line. */
export function parseRateRules(raw: unknown): RateRules & { problem: string | null } {
  const rules: RateRule[] = [];
  const uses = new Map<string, string[]>();
  for (const [i, l] of lines(raw).entries()) {
    if (l.length > 200 || /[<>]/.test(l)) return { rules, uses, problem: `Line ${i + 1}: up to 200 characters, without < or >.` };
    const use = /^(.+?):\s*use\s+(.+)$/i.exec(l);
    if (use && !l.includes("=")) {
      const item = use[1].trim().toLowerCase();
      uses.set(item, [...(uses.get(item) ?? []), use[2].trim().toLowerCase()]);
      continue;
    }
    const eq = l.lastIndexOf("=");
    if (eq < 0) return { rules, uses, problem: `Line ${i + 1}: write the rule, then = and the price, for example Castle Bounce House: hour = $40.` };
    const left = l.slice(0, eq).trim();
    const colon = left.indexOf(":");
    // a time like 5:00 PM has a colon too: only a colon followed by a space (or the end) starts the rule
    const split = /^(.+?):\s+(.+)$/.exec(left);
    let target: Target = null;
    let body = left;
    if (split && !/^time\b/i.test(left)) {
      const t = split[1].trim();
      body = split[2];
      const cat = /^category\s+(.+)$/i.exec(t);
      const tpl = /^template\s+(.+)$/i.exec(t);
      target = cat ? { kind: "category", name: cat[1].trim().toLowerCase() } : tpl ? { kind: "template", name: tpl[1].trim().toLowerCase() } : { kind: "item", name: t.toLowerCase() };
    } else if (colon === 0) return { rules, uses, problem: `Line ${i + 1}: write the item's name before the colon.` };
    const kind = parseKind(body);
    if (typeof kind === "string") return { rules, uses, problem: `Line ${i + 1}: ${kind}.` };
    const price = parsePrice(l.slice(eq + 1));
    if (typeof price === "string") return { rules, uses, problem: `Line ${i + 1}: ${price}.` };
    if (!target && (NEEDS_TARGET.includes(kind.kind) || price.kind !== "percent")) return { rules, uses, problem: `Line ${i + 1}: this rule needs an item, category or template first, for example Castle Bounce House: ${body.trim()} = ${l.slice(eq + 1).trim()}.` };
    if ((kind.kind === "extraHour" || kind.kind === "extraHalf") && price.kind !== "dollars") return { rules, uses, problem: `Line ${i + 1}: an extra hour needs a dollar price, for example $40.` };
    rules.push({ target, ...kind, price, text: l });
  }
  return { rules, uses, problem: null };
}

export const checkRateRules = (v: string): string | null => parseRateRules(v).problem;

export type RateLine = { key: number; productId: number; name: string; category: string; qty: number; unitPriceCents: number };
/** What the order says about the rental (all optional: a rule whose input is missing does not apply). */
export type RateContext = { eventDate: string; pickupDate?: string | null; spanDays?: number | null; startTime?: string | null; endTime?: string | null; address?: string | null; customerType?: string | null; extraCategories?: (productId: number) => string[]; /** a package's contents at their Catalog prices (packagesOn), or null */ contentsCents?: (productId: number) => number | null };

/** The rental hours from Rental Starts and Rental Ends, or null. */
export function rentalHours(ctx: RateContext): number | null {
  const a = ctx.startTime ? clock(ctx.startTime) : null;
  const b = ctx.endTime ? clock(ctx.endTime) : null;
  return a === null || b === null || b <= a ? null : (b - a) / 60;
}

const apply = (p: Price, base: number) => (p.kind === "dollars" ? p.cents : p.kind === "add" ? base + p.cents : Math.round((base * p.value) / 100));
const zipOf = (a: string) => /\b(\d{5})(?:-\d{4})?\s*(?:,?\s*(?:usa|us|united states))?\s*$/i.exec(a.trim())?.[1] ?? null;
const norm = (x: string) => ` ${x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

/** The line's price under one rule, or null when the rule does not apply to this rental. */
function priceBy(r: RateRule, all: RateRule[], base: number, ctx: RateContext): number | null {
  const hours = rentalHours(ctx);
  const days = ctx.spanDays && ctx.spanDays > 0 ? Math.round(ctx.spanDays) : null;
  switch (r.kind) {
    case "hour":
      return hours === null ? null : Math.round(apply(r.price, base) * hours);
    case "min": {
      if (hours === null) return null;
      const blockCents = apply(r.price, base);
      if (hours <= r.n) return blockCents;
      const same = (x: RateRule) => JSON.stringify(x.target) === JSON.stringify(r.target);
      const half = all.find((x) => x.kind === "extraHalf" && same(x));
      const hour = all.find((x) => x.kind === "extraHour" && same(x));
      const extra = hours - r.n;
      if (half) return blockCents + Math.ceil(extra * 2 - 1e-9) * apply(half.price, base);
      if (hour) return blockCents + Math.ceil(extra - 1e-9) * apply(hour.price, base);
      return blockCents;
    }
    case "extraHour":
    case "extraHalf":
      return null; // only with a "min" line
    case "week":
    case "month": {
      const size = r.kind === "week" ? 7 : 30;
      if (days === null || days < size) return null;
      const blocks = Math.floor(days / size);
      return blocks * apply(r.price, base * size) + (days - blocks * size) * base;
    }
    case "fixed":
      return apply(r.price, base);
    case "contents":
      return null; // priced in rateRuleTargets (it needs the line's item)
    case "overnight":
      return ctx.pickupDate && ctx.pickupDate > ctx.eventDate ? apply(r.price, base) : null;
    case "time": {
      const t = ctx.startTime ? clock(ctx.startTime) : null;
      return t !== null && t >= r.from && t < r.to ? apply(r.price, base) : null;
    }
    case "zip":
      return ctx.address && zipOf(ctx.address) === r.match ? apply(r.price, base) : null;
    case "town":
      return ctx.address && norm(ctx.address).includes(norm(r.match)) ? apply(r.price, base) : null;
    case "type":
      return ctx.customerType && ctx.customerType.trim().toLowerCase() === r.match.toLowerCase() ? apply(r.price, base) : null;
  }
}

const ruleTypesApply = (category: string) => !/laser/i.test(category) && !/paddle/i.test(category);

/**
 * Each line's price under the rate rules, from the line's own price. Only lines a rule targets are in the map. Switch
 * Off (the default): an empty map, so nothing changes.
 */
export function rateRuleTargets(ls: RateLine[], ctx: RateContext, s: Record<string, unknown>): Map<number, { cents: number; why: string }> {
  const out = new Map<number, { cents: number; why: string }>();
  if (!rateRulesOn(s)) return out;
  const { rules, uses } = parseRateRules(s.rateRules);
  if (!rules.length) return out;
  for (const l of ls) {
    if (!ruleTypesApply(l.category) || l.qty <= 0) continue;
    const name = l.name.trim().toLowerCase();
    const cats = [l.category, ...(ctx.extraCategories?.(l.productId) ?? [])].map((c) => c.trim().toLowerCase()).filter(Boolean);
    const tpls = [...(uses.get(name) ?? []), ...(uses.get(`#${l.productId}`) ?? [])];
    const isItem = (t: Target) => t?.kind === "item" && (t.name === name || t.name === `#${l.productId}`);
    const groups: RateRule[][] = [
      rules.filter((r) => isItem(r.target)),
      rules.filter((r) => r.target?.kind === "category" && cats.includes(r.target.name)),
      rules.filter((r) => r.target?.kind === "template" && tpls.includes(r.target.name)),
      rules.filter((r) => r.target === null),
    ];
    let hit: { cents: number; why: string } | null = null;
    for (const g of groups) {
      for (const r of g) {
        const inside = r.kind === "contents" ? (ctx.contentsCents?.(l.productId) ?? null) : null;
        const c = r.kind === "contents" ? (inside === null ? null : apply(r.price, inside)) : priceBy(r, g, l.unitPriceCents, ctx);
        if (c !== null) {
          hit = { cents: Math.max(0, c), why: `Rate rule: ${r.text}` };
          break;
        }
      }
      if (hit) break;
    }
    if (hit) out.set(l.key, hit);
  }
  return out;
}

/** A242: a package's contents at their Catalog prices, read once (only when a contents rule is written). */
export async function contentsPricer(exec: { execute: (q: ReturnType<typeof import("drizzle-orm").sql>) => Promise<{ rows: unknown[] }> }, s: Record<string, unknown>): Promise<((productId: number) => number | null) | undefined> {
  if (!rateRulesOn(s) || !parseRateRules(s.rateRules).rules.some((r) => r.kind === "contents")) return undefined;
  const contents = await (await import("@/lib/packages")).packagesInEffect(exec as never);
  if (!contents) return () => null;
  const ids = [...new Set([...contents.values()].flatMap((m) => [...m.keys()]))];
  const { sql } = await import("drizzle-orm");
  const rows = ids.length ? ((await exec.execute(sql`SELECT id, price_cents FROM products WHERE id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`)).rows as { id: number; price_cents: number }[]) : [];
  const price = new Map(rows.map((r) => [Number(r.id), Number(r.price_cents)]));
  return (pid) => {
    const m = contents.get(pid);
    return m ? [...m].reduce((n, [x, u]) => n + (price.get(x) ?? 0) * u, 0) : null;
  };
}

/** The customer's type by phone (for the live quote), or null. */
export async function customerTypeByPhone(phone: string | null | undefined): Promise<string | null> {
  const p = toE164(phone);
  if (!p) return null;
  const { db, schema } = await import("@/lib/db");
  const { eq } = await import("drizzle-orm");
  const r = await db.select({ t: schema.customers.customerType }).from(schema.customers).where(eq(schema.customers.phone, p)).limit(1);
  return r[0]?.t ?? null;
}
