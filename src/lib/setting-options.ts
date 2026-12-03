import { bookingLock, type CalendarSettings } from "@/lib/jewish-calendar";
import { TZ } from "@/lib/dates";

/**
 * Option rules (deep check addendum, Abraham, Dec 2, 2026, 10:45 PM ET): every Admin setting the Owner can change on All
 * Settings can also have its own rules, so he only picks or flips later and nothing new needs building:
 * - (2)(3) the value: any value the setting itself takes (a choice, a switch, an amount, a number of days, a time, text),
 *   checked by the setting's own rule;
 * - (4) where it applies: everywhere, or only on chosen channels (website, phone line, staff and Admin), categories,
 *   items, customers or orders;
 * - (5) when it applies: always, or from a start to an end (a date, or a date and time, New York time), on chosen
 *   weekdays, and only on Shabbos and Yom Tov or never on them;
 * - each rule has its own On or Off, so a rule can be kept ready and switched on later.
 * Nothing is applied while the list is empty (the default): every setting keeps the value the Owner set. A rule never
 * changes the saved setting; it only gives another value where and while it applies. When two rules apply, the lower
 * one on the list wins. Customer and phone words are never changed by a rule (they keep their approval steps).
 */
export const CHANNELS = ["website", "phone", "text", "admin"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABEL: Record<Channel, string> = { website: "Website", phone: "Phone Line", text: "Text Messages", admin: "Staff and Admin" };
export const SHABBOS_CHOICES = ["any", "only", "never"] as const;
export type ShabbosChoice = (typeof SHABBOS_CHOICES)[number];
export const SHABBOS_LABEL: Record<ShabbosChoice, string> = { any: "Any Time", only: "Only on Shabbos and Yom Tov", never: "Never on Shabbos and Yom Tov" };

/** Never changed by a rule, even if typed into the list by hand: the lists themselves and the switches that cost money
 * or record callers (those need the code sent to the Owner's phone on their own page). */
export const NEVER_BY_RULE = new Set(["optionRules", "settingChangeRoles", "sensitiveSwitchGuard", "callRecording", "googleLiveVoice", "solaPhonePayOn", "stripeProvider", "liveRefundsOn", "phoneCardProvider"]);

export type OptionRule = {
  id: string;
  key: string;
  /** stored the same type as the setting's default (a switch is true or false, everything else text) */
  value: boolean | string;
  on: boolean;
  channels?: Channel[];
  categoryIds?: number[];
  productIds?: number[];
  customerIds?: number[];
  orderIds?: number[];
  /** New York time: "2026-12-10" or "2026-12-10T18:00" */
  from?: string;
  to?: string;
  /** 0 = Sunday ... 6 = Saturday */
  weekdays?: number[];
  /** a daily time window, New York time, "HH:MM"; an end before the start runs past midnight (Website, Dec 3, 2026) */
  hours?: { from: string; to: string };
  shabbos?: ShabbosChoice;
  /** staff roles ("owner", "secretary", "delivery" or "role:ID"); only for the screens and actions of these people */
  roles?: string[];
  note?: string;
};

export type OptionContext = {
  channel?: Channel;
  categoryIds?: number[];
  productIds?: number[];
  customerId?: number | null;
  orderId?: number | null;
  /** the signed-in staff member's role, for rules limited to roles */
  role?: string | null;
};

const ids = (v: unknown): number[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const out = v.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return out.length ? [...new Set(out)] : undefined;
};
const WHEN = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;

/** The saved list (bad entries are left out, never guessed). */
export function parseOptionRules(raw: unknown): OptionRule[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return [];
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  const out: OptionRule[] = [];
  for (const x of list) {
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>;
    if (typeof r.key !== "string" || !r.key || typeof r.id !== "string") continue;
    if (typeof r.value !== "boolean" && typeof r.value !== "string") continue;
    const channels = Array.isArray(r.channels) ? (r.channels.filter((c) => (CHANNELS as readonly string[]).includes(String(c))) as Channel[]) : [];
    const weekdays = Array.isArray(r.weekdays) ? [...new Set(r.weekdays.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))] : [];
    const roles = Array.isArray(r.roles) ? [...new Set(r.roles.map(String).filter((x) => /^(owner|secretary|delivery|role:\d+)$/.test(x)))] : [];
    // "notOnRest: true" (the shape Other's scope layer uses) means the same as "never on Shabbos and Yom Tov"
    const shabbos = r.notOnRest === true ? "never" : r.shabbos;
    out.push({
      id: r.id,
      key: r.key,
      value: r.value,
      on: r.on === true,
      channels: channels.length ? channels : undefined,
      categoryIds: ids(r.categoryIds),
      productIds: ids(r.productIds),
      customerIds: ids(r.customerIds),
      orderIds: ids(r.orderIds),
      from: typeof r.from === "string" && WHEN.test(r.from) ? r.from : undefined,
      to: typeof r.to === "string" && WHEN.test(r.to) ? r.to : undefined,
      weekdays: weekdays.length ? weekdays : undefined,
      hours: dailyHours(r.hours),
      shabbos: (SHABBOS_CHOICES as readonly string[]).includes(String(shabbos)) ? (shabbos as ShabbosChoice) : "any",
      roles: roles.length ? roles : undefined,
      note: typeof r.note === "string" ? r.note.slice(0, 200) : undefined,
    });
  }
  return out;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** A daily window as saved, or nothing (a bad or empty window is left out, never guessed). */
export function dailyHours(v: unknown): { from: string; to: string } | undefined {
  if (!v || typeof v !== "object") return undefined;
  const h = v as Record<string, unknown>;
  return typeof h.from === "string" && typeof h.to === "string" && HHMM.test(h.from) && HHMM.test(h.to) && h.from !== h.to ? { from: h.from, to: h.to } : undefined;
}
/** Is "HH:MM" inside the daily window (start included, end not; an end before the start runs past midnight)? */
export const inHours = (time: string, h: { from: string; to: string }) => (h.from < h.to ? time >= h.from && time < h.to : time >= h.from || time < h.to);

/** Does the rule depend on who or what it is for (not only on the time)? */
export const isScoped = (r: OptionRule) => Boolean(r.channels || r.categoryIds || r.productIds || r.customerIds || r.orderIds || r.roles);

/** New York local "YYYY-MM-DDTHH:MM" and weekday. */
export function nyNow(now: Date): { stamp: string; weekday: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(now).map((x) => [x.type, x.value]));
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(String(p.weekday));
  return { stamp: `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`, weekday };
}

const startOf = (w: string) => (w.length === 10 ? `${w}T00:00` : w);
const endOf = (w: string) => (w.length === 10 ? `${w}T23:59` : w);

/** Is the rule in force now, for this context? */
export function ruleApplies(r: OptionRule, ctx: OptionContext, now: Date, restNow: () => boolean): boolean {
  if (!r.on) return false;
  const { stamp, weekday } = nyNow(now);
  if (r.from && stamp < startOf(r.from)) return false;
  if (r.to && stamp > endOf(r.to)) return false;
  if (r.weekdays && !r.weekdays.includes(weekday)) return false;
  if (r.hours && !inHours(stamp.slice(11, 16), r.hours)) return false;
  if (r.channels && (!ctx.channel || !r.channels.includes(ctx.channel))) return false;
  const hit = (want?: number[], have?: (number | null | undefined)[]) => !want || (have ?? []).some((h) => h != null && want.includes(h));
  if (!hit(r.categoryIds, ctx.categoryIds)) return false;
  if (!hit(r.productIds, ctx.productIds)) return false;
  if (!hit(r.customerIds, [ctx.customerId])) return false;
  if (!hit(r.orderIds, [ctx.orderId])) return false;
  if (r.roles && (!ctx.role || !r.roles.includes(ctx.role))) return false;
  if (r.shabbos === "only" && !restNow()) return false;
  if (r.shabbos === "never" && restNow()) return false;
  return true;
}

/**
 * The settings with the rules that apply here and now (a copy; the saved settings are not changed). With onlyUnscoped,
 * only the rules that depend on the time alone (getSettings uses this, as it does not know the channel or order).
 */
export function applyOptionRules<T extends Record<string, unknown>>(st: T, ctx: OptionContext = {}, now = new Date(), onlyUnscoped = false): T {
  const list = parseOptionRules(st.optionRules);
  if (!list.length) return st;
  let rest: boolean | null = null;
  const restNow = () => (rest ??= (() => {
    try {
      return bookingLock(now, st as unknown as CalendarSettings).locked;
    } catch {
      return false;
    }
  })());
  const out = { ...st } as Record<string, unknown>;
  for (const r of list) {
    if (NEVER_BY_RULE.has(r.key) || !(r.key in st)) continue;
    if (onlyUnscoped && isScoped(r)) continue;
    if (!ruleApplies(r, ctx, now, restNow)) continue;
    const def = st[r.key];
    out[r.key] = typeof def === "boolean" ? r.value === true || r.value === "on" || r.value === "true" : String(r.value);
  }
  return out as T;
}

/** The settings as they apply to this channel, category, item, customer or order right now. */
export async function settingsFor(ctx: OptionContext = {}, now = new Date()) {
  const { getSettings } = await import("@/lib/settings");
  return applyOptionRules(await getSettings(), ctx, now);
}

/** The categories of these items (for rules by category). */
export async function categoriesOf(productIds: number[]): Promise<number[]> {
  const list = [...new Set(productIds.filter((n) => Number.isInteger(n) && n > 0))];
  if (!list.length) return [];
  const { db, schema } = await import("@/lib/db");
  const { inArray } = await import("drizzle-orm");
  const rows = await db.select({ c: schema.products.categoryId }).from(schema.products).where(inArray(schema.products.id, list));
  return [...new Set(rows.map((r) => r.c).filter((c): c is number => typeof c === "number"))];
}

/** The context of an order: its customer, items and their categories. */
export async function orderContext(orderId: number, channel: Channel = "admin"): Promise<OptionContext> {
  const { db, schema } = await import("@/lib/db");
  const { eq } = await import("drizzle-orm");
  const [o] = await db.select({ customerId: schema.orders.customerId }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  const lines = await db.select({ p: schema.orderItems.productId }).from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  const productIds = [...new Set(lines.map((l) => l.p))];
  return { channel, orderId, customerId: o?.customerId ?? null, productIds, categoryIds: await categoriesOf(productIds) };
}

/** The settings for one order (its customer, items and categories), on this channel. */
export async function settingsForOrder(orderId: number, channel: Channel = "admin", now = new Date()) {
  return settingsFor(await orderContext(orderId, channel).catch(() => ({ channel, orderId })), now);
}

/** The settings as the public website uses them (the Owner's rules for the Website channel). */
export async function websiteSettings() {
  const { getSettings } = await import("@/lib/settings");
  const st = await getSettings();
  return applyOptionRules(st as unknown as Record<string, unknown>, { channel: "website" }) as unknown as typeof st;
}

/**
 * One setting's value here and now (for code that reads a value on its own, e.g. the phone line and text replies, Dec 3,
 * 2026): `base` is the value it would use without rules; the lowest rule for this key that applies to this channel, role,
 * order or customer at `at` gives the value instead, kept the same type as `base`. No rules: `base`, unchanged.
 */
export function effectiveValueFrom<T extends boolean | string | number>(rulesRaw: unknown, key: string, base: T, ctx: OptionContext & { at?: Date } = {}, restNow?: (at: Date) => boolean): T {
  if (NEVER_BY_RULE.has(key)) return base;
  const list = parseOptionRules(rulesRaw).filter((r) => r.key === key);
  if (!list.length) return base;
  const at = ctx.at ?? new Date();
  let rest: boolean | null = null;
  const rn = () => (rest ??= restNow ? restNow(at) : false);
  let out: T = base;
  for (const r of list) {
    if (!ruleApplies(r, ctx, at, rn)) continue;
    if (typeof base === "boolean") out = (r.value === true || r.value === "on" || r.value === "true") as T;
    else if (typeof base === "number") {
      const n = Number(r.value);
      if (Number.isFinite(n)) out = n as T;
    } else out = String(r.value) as T;
  }
  return out;
}

/** effectiveValueFrom with the saved rules and the Shabbos and Yom Tov times from the saved settings. */
export async function effectiveValue<T extends boolean | string | number>(key: string, base: T, ctx: OptionContext & { at?: Date } = {}): Promise<T> {
  const { getSettings } = await import("@/lib/settings");
  const st = await getSettings();
  const raw = (st as unknown as Record<string, unknown>).optionRules;
  if (!parseOptionRules(raw).some((r) => r.key === key)) return base;
  return effectiveValueFrom(raw, key, base, ctx, (at) => {
    try {
      return bookingLock(at, st as unknown as CalendarSettings).locked;
    } catch {
      return false;
    }
  });
}
