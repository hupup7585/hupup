import { and, gte, sql } from "drizzle-orm";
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

/** Add one to today's count (only while the switch is on, on the live site; never throws). */
export async function countVisit(kind: string, opts: { now?: Date; live?: boolean } = {}): Promise<boolean> {
  if (!(kind in VISIT_KINDS)) return false;
  const live = opts.live ?? (await import("@/lib/seo")).isLiveSite();
  if (!live || !(await visitsOn())) return false;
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
