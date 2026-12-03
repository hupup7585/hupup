/**
 * Item 43 (new plan, Abraham, Dec 2, 2026): the phone booking window, editable in Admin.
 *  - phoneBookAheadMonths: how far ahead the phone books (3 months to start, Abraham Nov 20, 2026; 1 to 24).
 *  - phoneBookAheadDays: a number of days instead of months (blank = use the months; 1 to 730).
 *  - phoneBookEarliestDays: the earliest day the phone books, in days from today (0 = today, as now; 0 to 60).
 *  - phoneBookWindowByCategory: per category, the same three numbers (JSON by category id; blank = the numbers above).
 * With nothing changed this gives exactly today's rule (lastPhoneDate with 3 months, from today). Reading it in the phone
 * flow (src/lib/ivr/parse.ts and flow.ts) is the Phone Line's part: until then Admin marks it "Needs Claude to connect".
 * Deep check A-25 (Dec 3, 2026): the phone reads the last date (months or days) while the Owner's switch
 * phoneWindowFromAdmin is on (Off = three months, as today). The spoken "Date too far ahead" line says "three months",
 * so its words should be changed and approved first. The earliest day and the per-category numbers still wait: they
 * need new phone words (a date too soon) and the item's category at the date question.
 */
export type WindowRule = { months?: number; days?: number; earliest?: number };
type St = Record<string, unknown> | null | undefined;

export const PHONE_WINDOW_DEFAULTS = { months: 3, earliest: 0 } as const;
export const PHONE_WINDOW_CONNECTED = false;

const whole = (v: unknown, min: number, max: number): number | undefined => {
  const s = String(v ?? "").trim();
  if (!/^\d{1,4}$/.test(s)) return undefined;
  const n = Number(s);
  return n >= min && n <= max ? n : undefined;
};

export function cleanRule(r: unknown): WindowRule {
  if (!r || typeof r !== "object") return {};
  const o = r as Record<string, unknown>;
  const out: WindowRule = {};
  const months = whole(o.months, 1, 24);
  const days = whole(o.days, 1, 730);
  const earliest = whole(o.earliest, 0, 60);
  if (months !== undefined) out.months = months;
  if (days !== undefined) out.days = days;
  if (earliest !== undefined) out.earliest = earliest;
  return out;
}

export function parseWindowByCategory(raw: unknown): Record<string, WindowRule> {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = v.trim() ? JSON.parse(v) : {};
    } catch {
      return {};
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, WindowRule> = {};
  for (const [k, r] of Object.entries(v as Record<string, unknown>)) {
    if (!/^\d{1,9}$/.test(k)) continue;
    const c = cleanRule(r);
    if (Object.keys(c).length) out[k] = c;
  }
  return out;
}

/** The rule for a category (or everyone's when none): its own numbers first, then the general ones, then today's. */
export function phoneWindowRule(st: St, categoryId?: number | null): { months: number; days: number | null; earliest: number } {
  const general = cleanRule({ months: st?.phoneBookAheadMonths, days: st?.phoneBookAheadDays, earliest: st?.phoneBookEarliestDays });
  const own = categoryId != null ? (parseWindowByCategory(st?.phoneBookWindowByCategory)[String(categoryId)] ?? {}) : {};
  const days = own.days ?? (own.months !== undefined ? undefined : general.days);
  return { months: own.months ?? general.months ?? PHONE_WINDOW_DEFAULTS.months, days: days ?? null, earliest: own.earliest ?? general.earliest ?? PHONE_WINDOW_DEFAULTS.earliest };
}

const pad = (n: number) => String(n).padStart(2, "0");
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const mm = m - 1 + months;
  const year = y + Math.floor(mm / 12);
  const month = (mm % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(Math.min(d, last))}`;
}

/** The first and last dates the phone books for a category, from today's date (YYYY-MM-DD). */
export function phoneWindow(todayISO: string, st: St, categoryId?: number | null): { first: string; last: string } {
  const r = phoneWindowRule(st, categoryId);
  return { first: addDays(todayISO, r.earliest), last: r.days !== null ? addDays(todayISO, r.days) : addMonths(todayISO, r.months) };
}
