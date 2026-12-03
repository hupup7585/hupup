/**
 * New plan, future phase built as switches (Abraham, Dec 3, 2026, 1:39 PM): UTM tracking, the website funnel and lead
 * scoring (D1 #382-383, #491-499). All three are Admin-only (staff see them; customers never do) and Off by default.
 *
 * - UTM tracking ("siteUtmOn"): when a form is sent from a page address with utm_source, utm_medium or utm_campaign
 *   (for example from an ad or a flyer link), those three are kept with the inquiry's page. Nothing else from the address,
 *   no cookies, nothing about the visitor.
 * - Funnel ("siteFunnelOn"): on Website Inquiries, the last 30 days: page views and taps (only while the visit counter
 *   is on), inquiries, inquiries turned into orders, and inquiries by source.
 * - Lead score ("siteLeadScoreOn"): a number from 0 to 100 and Hot, Warm or Cool on each inquiry, from what the form
 *   says (how soon the event is, an organization, how many people, details filled in). A guide for who to call first;
 *   it changes nothing by itself.
 */
const on = (v: unknown) => v === true || v === "true" || v === "on";
export const utmOn = (s: Record<string, unknown>) => on(s.siteUtmOn);
export const funnelOn = (s: Record<string, unknown>) => on(s.siteFunnelOn);
export const leadScoreOn = (s: Record<string, unknown>) => on(s.siteLeadScoreOn);

export type Utm = { source?: string; medium?: string; campaign?: string };
const clean = (v: string | null) => (v ?? "").replace(/[^A-Za-z0-9 _.\-]/g, "").trim().slice(0, 60);

/** The UTM codes in a page address (full or starting with /); none = {}. */
export function utmFrom(url: string | null | undefined): Utm {
  if (!url) return {};
  let q: URLSearchParams;
  try {
    q = new URL(url, "https://x.invalid").searchParams;
  } catch {
    return {};
  }
  const out: Utm = {};
  const source = clean(q.get("utm_source"));
  const medium = clean(q.get("utm_medium"));
  const campaign = clean(q.get("utm_campaign"));
  if (source) out.source = source;
  if (medium) out.medium = medium;
  if (campaign) out.campaign = campaign;
  return out;
}

/** The page kept with an inquiry: the form's page, plus the UTM codes from where it was sent while the switch is on. */
export function pageWithUtm(page: string, referer: string | null | undefined, s: Record<string, unknown>): string {
  if (!utmOn(s)) return page;
  const u = utmFrom(referer);
  const parts = (["source", "medium", "campaign"] as const).filter((k) => u[k]).map((k) => `utm_${k}=${encodeURIComponent(u[k]!)}`);
  return parts.length ? `${page}?${parts.join("&")}` : page;
}

/** Where a lead came from, for the funnel: its utm_source, or "Website (no campaign)". */
export const leadSource = (sourcePage: string | null | undefined) => utmFrom(sourcePage).source || "Website (no campaign)";

type LeadLike = { kind: string; eventDate: string | null; attendance: number | null; email: string | null; interest: string | null; town: string | null; address: string | null; location: string | null; message: string | null; duplicateOf: number | null };

/** 0 to 100, and Hot (60 and up), Warm (30 and up) or Cool. */
export function leadScore(r: LeadLike, today: string): { score: number; label: "Hot" | "Warm" | "Cool"; why: string[] } {
  let n = 0;
  const why: string[] = [];
  const add = (p: number, w: string) => {
    n += p;
    why.push(`${p > 0 ? "+" : ""}${p} ${w}`);
  };
  if (r.eventDate && /^\d{4}-\d{2}-\d{2}$/.test(r.eventDate)) {
    const days = Math.round((Date.parse(`${r.eventDate}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
    if (days >= 0 && days <= 30) add(35, "event within 30 days");
    else if (days > 30 && days <= 90) add(20, "event within 90 days");
    else if (days > 90) add(10, "event date given");
  }
  if (r.kind === "organization") add(20, "school or organization");
  if (r.attendance && r.attendance >= 100) add(15, "100 people or more");
  else if (r.attendance && r.attendance >= 30) add(8, "30 people or more");
  if (r.interest?.trim()) add(10, "said what they want");
  if (r.town?.trim() || r.address?.trim() || r.location?.trim()) add(10, "gave the place");
  if (r.email?.trim()) add(5, "gave an email");
  if ((r.message ?? "").trim().length >= 20) add(5, "wrote a message");
  if (r.duplicateOf) add(-15, "same person as an earlier inquiry");
  const score = Math.max(0, Math.min(100, n));
  return { score, label: score >= 60 ? "Hot" : score >= 30 ? "Warm" : "Cool", why };
}

export type Funnel = { days: number; views: number | null; calls: number | null; texts: number | null; inquiries: number; converted: number; bySource: [string, number][] };

/** The last `days` days: visits (null while the counter is off), inquiries, converted, and inquiries by source. */
export async function websiteFunnel(days = 30, now = new Date()): Promise<Funnel> {
  const { db, schema } = await import("@/lib/db");
  const { gt } = await import("drizzle-orm");
  const since = new Date(now.getTime() - days * 86_400_000);
  const rows = await db.select({ status: schema.websiteInquiries.status, sourcePage: schema.websiteInquiries.sourcePage, duplicateOf: schema.websiteInquiries.duplicateOf }).from(schema.websiteInquiries).where(gt(schema.websiteInquiries.createdAt, since));
  const v = await import("@/lib/site-visits");
  const counting = await v.visitsOn();
  const t = counting ? await v.visitTotals(days, now) : null;
  const by = new Map<string, number>();
  for (const r of rows) if (!r.duplicateOf) by.set(leadSource(r.sourcePage), (by.get(leadSource(r.sourcePage)) ?? 0) + 1);
  return {
    days,
    views: t?.view ?? null,
    calls: t?.call ?? null,
    texts: t?.text ?? null,
    inquiries: rows.filter((r) => !r.duplicateOf).length,
    converted: rows.filter((r) => r.status === "converted").length,
    bySource: [...by.entries()].sort((a, b) => b[1] - a[1]),
  };
}
