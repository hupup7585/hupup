import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * O-13 (deep check, Dec 2, 2026): when no email reached info@ for N days (the domain's mail or the Cloudflare email
 * Worker may be broken), the Owner gets an alert (Owner alerts > "no_inbound_email", OFF by default; at most once a
 * day) and the Dashboard shows a warning while the alert is on. N = inboundQuietDays (default 3).
 */
export const QUIET_ALERT_ACTION = "inbound_email.quiet_alert";
export function quietDaysOf(v: unknown): number {
  const n = Number(String(v ?? "").trim());
  return Number.isInteger(n) && n >= 1 && n <= 60 ? n : 3;
}
export const checkQuietDays = (v: string) => (/^\d+$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 60 ? null : "Write a whole number of days from 1 to 60.");

export type Quiet = { quiet: boolean; days: number; lastReceivedAt: Date | null };

export async function inboundQuiet(now = new Date()): Promise<Quiet> {
  const { getSettings } = await import("@/lib/settings");
  const days = quietDaysOf(await (await import("@/lib/setting-scope")).settingHere("inboundQuietDays"));
  const [r] = await db.select({ at: schema.inboxEmails.receivedAt }).from(schema.inboxEmails).orderBy(desc(schema.inboxEmails.receivedAt)).limit(1);
  const lastReceivedAt = r?.at ?? null;
  // a brand-new Inbox with nothing ever received is not "quiet" (nothing to compare with)
  const quiet = Boolean(lastReceivedAt) && now.getTime() - lastReceivedAt!.getTime() > days * 86_400_000;
  return { quiet, days, lastReceivedAt };
}

/** Is the Owner's alert switched on (off by default)? */
export async function quietAlertOn(): Promise<boolean> {
  const { loadAlerts, routeOf } = await import("@/lib/owner-alert-routes");
  return routeOf(await loadAlerts(), "no_inbound_email").on;
}

/** Run with the full jobs: alert the Owner (once a day at most) while no email came in for N days. */
export async function inboundQuietAlert(now = new Date()): Promise<{ alerted: boolean; quiet: boolean }> {
  if (!(await quietAlertOn())) return { alerted: false, quiet: false };
  const q = await inboundQuiet(now);
  if (!q.quiet) return { alerted: false, quiet: false };
  const [recent] = await db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, QUIET_ALERT_ACTION), gte(schema.auditLog.createdAt, new Date(now.getTime() - 86_400_000)), sql`(${schema.auditLog.after}->>'sent') = 'true'`)).limit(1);
  if (recent) return { alerted: false, quiet: true }; // only a SENT alert counts: a failed send is tried again next run
  const { ownerAlertEmail } = await import("@/lib/owner-alert-routes");
  const { dualDateTime } = await import("@/lib/dual-date");
  const r = await ownerAlertEmail("no_inbound_email", process.env.ADMIN_EMAIL || "", `No email has reached info@ for ${q.days} days`,
    `The last email to info@ arrived on ${dualDateTime(q.lastReceivedAt!)}. If customers have written since, their mail is not reaching Admin > Inbox: please check the domain's email settings and the Cloudflare email Worker. Admin > Inbox shows the details.`);
  await db.insert(schema.auditLog).values({ action: QUIET_ALERT_ACTION, entityType: "inbound_email", entityId: "quiet", after: { days: q.days, sent: r.sent }, createdAt: now });
  return { alerted: r.sent, quiet: true };
}
