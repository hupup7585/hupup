import { and, desc, eq, gt, isNull, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BUSINESS_NAME } from "@/lib/config";

/**
 * Decided item A25 (Nov 12-17, 2026): a text to the Owner for every info@ email (the decision, "each"). The listed
 * alternatives (infoTextMode): "digest" (one text with the scheduler's 3-hourly jobs listing the emails since the last
 * one) or "daily" (one such text a day). Off is the existing switch on Owner Alerts (info_email_text).
 */
export type InfoTextMode = "each" | "digest" | "daily";
export const infoTextMode = (st: Record<string, unknown>): InfoTextMode => (st.infoTextMode === "digest" || st.infoTextMode === "daily" ? st.infoTextMode : "each");
const DAY_GAP_MS = 20 * 3600_000;
const LISTED = 8;

/** The digest text: how many emails and who they are from (with the subject), at most LISTED of them. */
export function digestText(list: { fromName: string | null; fromAddress: string; subject: string | null }[], since: Date): string {
  const when = since.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" });
  const lines = list.slice(0, LISTED).map((e, i) => `${i + 1}) ${e.fromName?.trim() || e.fromAddress}: ${(e.subject ?? "(no subject)").trim().slice(0, 60)}`);
  const more = list.length > LISTED ? ` and ${list.length - LISTED} more` : "";
  return `${BUSINESS_NAME}: ${list.length} new info@ email${list.length === 1 ? "" : "s"} since ${when}${more}. ${lines.join(" ")} Open the Admin inbox to read them.`;
}

/** Run with the 3-hourly jobs: sends the digest when it is chosen and due. Nothing is sent when no email came in. */
export async function sendInfoDigest(now = new Date()): Promise<{ sent: boolean; count: number; mode: InfoTextMode; why?: string }> {
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const mode = infoTextMode(st);
  if (mode === "each") return { sent: false, count: 0, mode, why: "a text for each email (the default)" };
  const routes = await import("@/lib/owner-alert-routes");
  if (!routes.routeOf(await routes.loadAlerts(), "info_email_text").on) return { sent: false, count: 0, mode, why: "info@ texts are off on Owner Alerts" };
  const [last] = await db.select({ at: schema.auditLog.createdAt, after: schema.auditLog.after }).from(schema.auditLog).where(eq(schema.auditLog.action, "inbox.info_digest_sent")).orderBy(desc(schema.auditLog.createdAt)).limit(1);
  // audit Dec 4 (Other): from the exact moment the last digest looked (saved with it), so an email filed while it was
  // being sent is in the next one
  const upTo = (last?.after as { upTo?: string } | null)?.upTo;
  const since = upTo && !Number.isNaN(Date.parse(upTo)) ? new Date(upTo) : (last?.at ?? new Date(now.getTime() - 24 * 3600_000));
  if (mode === "daily" && last && now.getTime() - last.at.getTime() < DAY_GAP_MS) return { sent: false, count: 0, mode, why: "sent less than a day ago" };
  const e = schema.inboxEmails;
  // audit Dec 4 (Other): by when the email was filed here, not the sender's Date line (a delayed email or a wrong
  // clock on the sender's computer was never listed)
  // A516 audit (Dec 4, 2026): while the Owner's hide switch is on, an email the Owner hid is not listed (the text may go to staff)
  const hide = await (await import("@/lib/inbox-hide")).inboxHideOn();
  const list = await db.select({ fromName: e.fromName, fromAddress: e.fromAddress, subject: e.subject }).from(e).where(and(gt(e.createdAt, since), lte(e.createdAt, now), isNull(e.trashedAt), isNull(e.spamAt), hide ? isNull(e.hiddenAt) : undefined)).orderBy(e.createdAt);
  if (!list.length) return { sent: false, count: 0, mode, why: "no new email" };
  const { sendSms } = await import("@/lib/notify");
  const r = await sendSms(await routes.infoTextPhone(), digestText(list, since), { kind: "system", event: "info_email_alert" });
  if (r.sent) await db.insert(schema.auditLog).values({ action: "inbox.info_digest_sent", entityType: "inbox", entityId: "digest", after: { count: list.length, mode, upTo: now.toISOString() } });
  return { sent: Boolean(r.sent), count: list.length, mode };
}
