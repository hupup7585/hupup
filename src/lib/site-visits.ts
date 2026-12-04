import { createHash } from "node:crypto";
import { and, eq, gte, like, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Deep check W-09 (Dec 2, 2026): website visit numbers. Cookie-free and with no personal data: only a count per day
 * of page views, phone taps, text taps and text sign-ups. Admin "siteVisitsOn" (Website: switches), Off by default.
 * Previews are never counted (live site only), nor Admin pages.
 */
export const VISIT_KINDS = { view: "Page views", call: "Phone taps", text: "Text taps", signup: "Text sign-ups" } as const;
export type VisitKind = keyof typeof VISIT_KINDS;

export async function visitsOn(): Promise<boolean> {
  try {
    const { getSettings } = await import("@/lib/settings");
    const v = ((await getSettings()) as Record<string, unknown>).siteVisitsOn;
    return v === true || v === "true" || v === "on";
  } catch {
    return false;
  }
}

/** The day in New York time (yyyy-mm-dd). */
export function nyDay(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/**
 * Main CR-19 (Dec 3, 2026): at most N counts an hour from one internet address (Admin siteVisitsPerIpHour, 60), so
 * nobody can inflate the daily numbers. Kept in memory only, under a one-way code of the address (never the address
 * itself, never saved), and forgotten after the hour. No address (or a server restart) = counted as before.
 */
export const VISITS_PER_IP_HOUR_DEFAULT = 60;
const seen = new Map<string, { hour: number; n: number }>();
/** scope "detail" = the page map and taps, kept apart so they never use up the plain counts' hourly limit (audit Dec 4). */
export function visitAllowed(ip: string | null | undefined, limit: number, now = new Date(), scope: "visit" | "detail" = "visit"): boolean {
  if (!ip) return true;
  const hour = Math.floor(now.getTime() / 3_600_000);
  if (seen.size > 10_000) for (const [k, v] of seen) if (v.hour !== hour) seen.delete(k);
  const key = createHash("sha256").update(`${scope}:${ip}`).digest("hex").slice(0, 24);
  const cur = seen.get(key);
  const n = cur && cur.hour === hour ? cur.n : 0;
  if (n >= limit) return false;
  seen.set(key, { hour, n: n + 1 });
  return true;
}
export function visitLimitFrom(s: Record<string, unknown>): number {
  const n = Math.round(Number(s.siteVisitsPerIpHour ?? VISITS_PER_IP_HOUR_DEFAULT));
  return Number.isFinite(n) && n >= 1 && n <= 1000 ? n : VISITS_PER_IP_HOUR_DEFAULT;
}

/** Add one to today's count (only while the switch is on, on the live site, within the hourly limit; never throws). */
export async function countVisit(kind: string, opts: { now?: Date; live?: boolean; ip?: string | null } = {}): Promise<boolean> {
  if (!(kind in VISIT_KINDS)) return false;
  const live = opts.live ?? (await import("@/lib/seo")).isLiveSite();
  if (!live || !(await visitsOn())) return false;
  try {
    const { getSettings } = await import("@/lib/settings");
    if (!visitAllowed(opts.ip, visitLimitFrom((await getSettings()) as Record<string, unknown>), opts.now)) return false;
  } catch {
    return false;
  }
  try {
    await db
      .insert(schema.siteVisitDays)
      .values({ day: nyDay(opts.now), kind, count: 1 })
      .onConflictDoUpdate({ target: [schema.siteVisitDays.day, schema.siteVisitDays.kind], set: { count: sql`${schema.siteVisitDays.count} + 1` } });
    return true;
  } catch {
    return false;
  }
}

/** Totals for the last `days` days (today included), per kind. */
export async function visitTotals(days: number, now = new Date()): Promise<Record<VisitKind, number>> {
  const from = nyDay(new Date(now.getTime() - (days - 1) * 86_400_000));
  const rows = await db.select().from(schema.siteVisitDays).where(and(gte(schema.siteVisitDays.day, from)));
  const out = { view: 0, call: 0, text: 0, signup: 0 } as Record<VisitKind, number>;
  for (const r of rows) if (r.kind in out) out[r.kind as VisitKind] += r.count;
  return out;
}

/**
 * Coverage A492/A383 (switch siteVisitDetailOn, Off): one count for a page ("page:/path") or a tapped link
 * ("click:phone", "click:/faq"), under the same rules as countVisit (live site, visits on, the hourly limit).
 */
export async function countVisitDetail(kind_: "page" | "click", value: unknown, opts: { now?: Date; live?: boolean; ip?: string | null } = {}): Promise<boolean> {
  const d = await import("@/lib/site-visit-detail");
  const v = kind_ === "page" ? d.countedPath(value) : d.countedTarget(value);
  if (!v) return false;
  const live = opts.live ?? (await import("@/lib/seo")).isLiveSite();
  if (!live || !(await visitsOn())) return false;
  try {
    const { getSettings } = await import("@/lib/settings");
    const s = (await getSettings()) as Record<string, unknown>;
    if (!d.visitDetailOn(s) || !visitAllowed(opts.ip, visitLimitFrom(s), opts.now, "detail")) return false;
    // audit Dec 3: at most DETAIL_KINDS_PER_DAY different pages and links a day, so made-up addresses cannot fill the table
    const day = nyDay(opts.now);
    const kind = `${d.DETAIL_PREFIX[kind_]}${v}`;
    const today = await db.select({ kind: schema.siteVisitDays.kind }).from(schema.siteVisitDays).where(and(eq(schema.siteVisitDays.day, day), like(schema.siteVisitDays.kind, `${d.DETAIL_PREFIX[kind_]}%`)));
    if (!today.some((r) => r.kind === kind) && today.length >= d.DETAIL_KINDS_PER_DAY) return false;
    await db
      .insert(schema.siteVisitDays)
      .values({ day, kind, count: 1 })
      .onConflictDoUpdate({ target: [schema.siteVisitDays.day, schema.siteVisitDays.kind], set: { count: sql`${schema.siteVisitDays.count} + 1` } });
    return true;
  } catch {
    return false;
  }
}

/** The busiest pages and taps over the last `days` days (most first, at most `top` each). */
export async function visitDetailTotals(days: number, top = 15, now = new Date()): Promise<{ pages: [string, number][]; clicks: [string, number][] }> {
  const from = nyDay(new Date(now.getTime() - (days - 1) * 86_400_000));
  const rows = await db.select().from(schema.siteVisitDays).where(and(gte(schema.siteVisitDays.day, from)));
  const sum = (prefix: string) => {
    const m = new Map<string, number>();
    for (const r of rows) if (r.kind.startsWith(prefix)) m.set(r.kind.slice(prefix.length), (m.get(r.kind.slice(prefix.length)) ?? 0) + r.count);
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, top);
  };
  return { pages: sum("page:"), clicks: sum("click:") };
}
