/**
 * One discount per order, and which discounts may combine (Abraham, Dec 2, 2026, 12:04 AM, 12:10 AM, updated 12:11 AM).
 *
 *  - Each discount has "Can combine with other discounts" Yes / No (No to start). With Yes, the Owner ticks which other
 *    discounts it may combine with. Two discounts combine only when EACH one lists the other.
 *  - The group of discounts that may all combine with each other and saves the customer the most applies; a No
 *    discount always stands alone. With every discount on No (the start), an order gets only ONE discount: whichever
 *    saves the customer more (the free 4th Sunday, the personal discount, or the laser every 3rd pack).
 *  - The "Only one discount can be used per order" lines play only when a discount was left out for this reason.
 *
 * Thursday to Sunday 1.5x, the Mutze Shabbos price and the second day at half price are how such a booking is priced:
 * when the booking has one, it always applies, and a money-off discount joins it only when both list each other. The
 * laser every 3rd pack stays with them as before (the phone says that price for a two-day booking, and the caller
 * never pays more than he heard): a question for Abraham.
 */
export const DISCOUNT_KEYS = ["fourthSunday", "personal", "laserPack", "thuSun", "mutze", "secondDay"] as const;
export type DiscountKey = (typeof DISCOUNT_KEYS)[number];

/** Admin names (Title Case, capitals style guide). */
export const DISCOUNT_NAMES: Record<DiscountKey, string> = {
  fourthSunday: "Free 4th Sunday",
  personal: "Personal Discount",
  laserPack: "Laser Every 3rd Pack",
  thuSun: "Thursday to Sunday 1.5x",
  mutze: "Mutze Shabbos Discount",
  secondDay: "Second Day Half Price",
};

export type CombineRule = { combine: boolean; with: DiscountKey[] };
export type CombineConfig = Record<DiscountKey, CombineRule>;

const isKey = (k: unknown): k is DiscountKey => typeof k === "string" && (DISCOUNT_KEYS as readonly string[]).includes(k);

/**
 * The Owner's rules (app_settings "discountCombine"); every discount No when never set. Orders made under the older
 * "How offers combine: add" setting (Nov 26, 2026) keep it: the personal discount, the 4th Sunday and the laser pack
 * combine with each other until the Owner saves this page.
 */
export function parseCombine(raw: unknown, legacyStacking?: unknown): CombineConfig {
  const out = Object.fromEntries(DISCOUNT_KEYS.map((k) => [k, { combine: false, with: [] as DiscountKey[] }])) as CombineConfig;
  let v = raw;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      v = null;
    }
  }
  if (v && typeof v === "object") {
    for (const k of DISCOUNT_KEYS) {
      const r = (v as Record<string, unknown>)[k] as { combine?: unknown; with?: unknown } | undefined;
      if (!r) continue;
      out[k] = { combine: r.combine === true || r.combine === "true", with: Array.isArray(r.with) ? [...new Set(r.with.filter(isKey).filter((x) => x !== k))] : [] };
    }
    return out;
  }
  if (legacyStacking === "add") {
    const trio: DiscountKey[] = ["personal", "fourthSunday", "laserPack"];
    for (const k of trio) out[k] = { combine: true, with: trio.filter((x) => x !== k) };
  }
  return out;
}

/** Both discounts say Yes and each ticks the other. */
export const canCombine = (c: CombineConfig, a: DiscountKey, b: DiscountKey) => a !== b && c[a].combine && c[b].combine && c[a].with.includes(b) && c[b].with.includes(a);

/** Every discount in the group may combine with every other one in it. */
export const groupAllowed = (c: CombineConfig, keys: DiscountKey[]) => keys.every((a, i) => keys.slice(i + 1).every((b) => canCombine(c, a, b)));

/**
 * The best group: `options` are the discounts this order qualifies for, with what each saves alone; `fixed` (a booking's
 * own price: Thursday to Sunday, Mutze Shabbos, second day) is always in the group. `value(keys)` says what a group
 * saves in all (so the caller decides how amounts add up). Ties keep the earlier option (the order of `options`).
 */
export function bestGroup(c: CombineConfig, options: { key: DiscountKey; cents: number }[], value: (keys: DiscountKey[]) => number, fixed?: DiscountKey, withFixedAlways: DiscountKey[] = []) {
  const keys = options.filter((o) => o.cents > 0).map((o) => o.key);
  let best: DiscountKey[] = [];
  let bestValue = fixed ? value([]) : 0;
  const n = keys.length;
  // the groups in a fixed order: one discount first (in the options' order), then larger groups
  const groups: DiscountKey[][] = [];
  for (let mask = 1; mask < 1 << n; mask++) groups.push(keys.filter((_, i) => mask & (1 << i)));
  groups.sort((a, b) => a.length - b.length || keys.indexOf(a[0]) - keys.indexOf(b[0]));
  for (const g of groups) {
    if (!groupAllowed(c, g) || (fixed && !g.every((k) => withFixedAlways.includes(k) || canCombine(c, fixed, k)))) continue;
    const v = value(g);
    if (v > bestValue) {
      best = g;
      bestValue = v;
    }
  }
  const leftOut = keys.filter((k) => !best.includes(k));
  return { keys: best, leftOut };
}

/** Abraham's approved lines (Dec 2, 2026, 12:04 AM), written ("{total}" = the order total). */
export const ONE_DISCOUNT_TEXT = {
  fourthSunday: "Your free fourth Sunday was applied. Only one discount can be used per order. Your order total will be {total}.",
  personal: "Your discount was applied. Only one discount can be used per order. Your order total will be {total}.",
} as const;

/**
 * Proposed lines for the other cases (NOT live: waiting for Abraham). Until approved, a left-out discount whose winner
 * is one of these plays no line.
 */
export const ONE_DISCOUNT_PROPOSED = {
  laserPack: "Your laser tag pack discount was applied. Only one discount can be used per order. Your order total will be {total}.",
} as const;

/** Which approved line fits (null = none): only when a discount was left out because of the combine rules. */
export function oneDiscountKind(applied: DiscountKey[], leftOut: DiscountKey[]): "fourthSunday" | "personal" | null {
  if (!leftOut.length) return null;
  if (applied.includes("fourthSunday")) return "fourthSunday";
  if (applied.includes("personal")) return "personal";
  return null;
}

export function oneDiscountText(kind: "fourthSunday" | "personal", totalCents: number): string {
  return ONE_DISCOUNT_TEXT[kind].replace("{total}", `$${(totalCents / 100).toFixed(2)}`);
}

/**
 * The line for a booking (its rental days), or null: when one of its days had a discount left out by the combine rules
 * (saved with its price, orders.ts recalcSubtotal). `totalCents` = the order total said in the line.
 */
export async function oneDiscountNotice(orderIds: number[], totalCents: number): Promise<{ kind: "fourthSunday" | "personal"; text: string } | null> {
  if (!orderIds.length) return null;
  const { db, schema } = await import("@/lib/db");
  const { inArray } = await import("drizzle-orm");
  const rows = await db.select({ key: schema.appSettings.key, value: schema.appSettings.value }).from(schema.appSettings).where(inArray(schema.appSettings.key, orderIds.map((id) => `one_discount:order:${id}`)));
  // in the booking's day order
  const byKey = new Map(rows.map((r) => [r.key, r.value as { kind?: unknown } | null]));
  for (const id of orderIds) {
    const kind = byKey.get(`one_discount:order:${id}`)?.kind;
    if (kind === "fourthSunday" || kind === "personal") return { kind, text: oneDiscountText(kind, totalCents) };
  }
  return null;
}
