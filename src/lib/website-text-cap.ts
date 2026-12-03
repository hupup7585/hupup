import { and, gt, inArray, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Deep check W-14 (Dec 2, 2026): a business-wide daily cap on the texts the WEBSITE can make us send (text sign-ups,
 * sign-up codes and "Text me the catalog"), on top of the per-number and per-internet-address limits, so many different
 * internet addresses (a bot network) cannot run up texting costs. Admin setting "siteTextsPerDayMax": 0 (now) = no cap,
 * as today. At the cap the forms show their usual "try again later" line and the Owner gets one alert a day.
 */
export const WEBSITE_TEXT_ACTIONS = ["sms.web_signup_claim", "sms.web_signup_code", "catalog.website_text_request"] as const;
const ALERT = "website.text_cap_alert";

export async function websiteTextCap(): Promise<number> {
  try {
    const { getSettings } = await import("@/lib/settings");
    const n = Number(((await getSettings()) as Record<string, unknown>).siteTextsPerDayMax);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

/** True when the website already made its most texts in the last 24 hours (and alerts the Owner once that day). */
export async function websiteTextCapReached(now: Date = new Date()): Promise<boolean> {
  const cap = await websiteTextCap();
  if (!cap) return false;
  const since = new Date(now.getTime() - 24 * 3600 * 1000);
  const [r] = await db
    .select({ n: sql<number>`count(*)` })
    .from(schema.auditLog)
    .where(and(inArray(schema.auditLog.action, [...WEBSITE_TEXT_ACTIONS]), gt(schema.auditLog.createdAt, since)));
  if (Number(r?.n ?? 0) < cap) return false;
  const [told] = await db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, ALERT), gt(schema.auditLog.createdAt, since))).limit(1);
  if (!told) {
    await db.insert(schema.auditLog).values({ action: ALERT, entityType: "system", entityId: "website", after: { cap } });
    const { alertOwner } = await import("@/lib/ops-alerts");
    await alertOwner(
      "the website reached its daily text limit",
      `The website asked for ${cap} or more texts in the last 24 hours (text sign-ups, sign-up codes and Text me the catalog), so it stopped sending more for now. Visitors see the usual try again later line. If this was real customers, raise the limit in Admin > All settings (Website: switches, most texts a day).`,
      { type: "system", id: "website-text-cap" },
    ).catch(() => null);
  }
  return true;
}
