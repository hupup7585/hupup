import { desc, eq, gt, gte, lt } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * O-21 (deep check, Dec 2, 2026): problems the code hit (a scheduled job that failed after its tries, a payment that
 * could not be booked) are kept in the error log for 60 days, shown in System status ("Problems in the Last 7 Days"),
 * and, when the Owner turns on the "Daily problems summary" alert (off by default), emailed once a day when there are
 * new ones. Recording never throws (the console line is still in Vercel's logs).
 */
export const KEEP_DAYS = 60;
export const SUMMARY_ACTION = "error_log.summary_sent";

export async function logProblem(where: string, e: unknown, orderId?: number | null): Promise<void> {
  try {
    let message = (e instanceof Error ? e.message : String(e ?? "")).slice(0, 1000) || "(no message)";
    // O27: the request's reference (Vercel's id), only while requestRefOn is on
    // audit Dec 3, 2026: reading the switch can never stop the problem from being recorded
    try {
      const { getSettings } = await import("@/lib/settings");
      if ((await getSettings()).requestRefOn === true) {
        const { currentRequestRef, withRef } = await import("@/lib/request-ref");
        message = withRef(message, await currentRequestRef());
      }
    } catch {
      // recorded without the reference
    }
    await db.insert(schema.errorLog).values({ where: where.slice(0, 200), message, orderId: orderId ?? null });
  } catch {
    // the console line is still in the logs
  }
}

export async function recentProblems(days = 7, now = new Date()) {
  return db
    .select()
    .from(schema.errorLog)
    .where(gte(schema.errorLog.at, new Date(now.getTime() - days * 86_400_000)))
    .orderBy(desc(schema.errorLog.at))
    .limit(200);
}

/** Daily: drop problems older than 60 days (only this log), and send the summary when the alert is on. */
export async function dailyProblems(now = new Date()): Promise<{ removed: number; sent: boolean; count: number }> {
  const removed = await db.delete(schema.errorLog).where(lt(schema.errorLog.at, new Date(now.getTime() - KEEP_DAYS * 86_400_000))).returning({ id: schema.errorLog.id });
  const { loadAlerts, routeOf, ownerAlertEmail } = await import("@/lib/owner-alert-routes");
  if (!routeOf(await loadAlerts(), "problems_summary").on) return { removed: removed.length, sent: false, count: 0 };
  const since = await lastSummaryAt(now);
  const fresh = await db.select().from(schema.errorLog).where(gt(schema.errorLog.at, since)).orderBy(desc(schema.errorLog.at)).limit(50);
  if (!fresh.length) return { removed: removed.length, sent: false, count: 0 };
  const { config } = await import("@/lib/config");
  const lines = fresh.map((p) => `- ${p.at.toISOString().slice(0, 16).replace("T", " ")} UTC · ${p.where}${p.orderId ? ` · order #${p.orderId}` : ""}: ${p.message.slice(0, 200)}`);
  const r = await ownerAlertEmail("problems_summary", config.adminEmail(), `Hup Up Attractions: ${fresh.length} problem${fresh.length === 1 ? "" : "s"} since the last summary`, `${lines.join("\n")}\n\nAll problems of the last 7 days are in Admin > System status.\n${config.baseUrl()}/admin/status`);
  await db.insert(schema.auditLog).values({ action: SUMMARY_ACTION, entityType: "error_log", entityId: "summary", after: { count: fresh.length, sent: r.sent }, createdAt: now });
  return { removed: removed.length, sent: r.sent, count: fresh.length };
}

async function lastSummaryAt(now: Date): Promise<Date> {
  const [row] = await db.select({ at: schema.auditLog.createdAt }).from(schema.auditLog).where(eq(schema.auditLog.action, SUMMARY_ACTION)).orderBy(desc(schema.auditLog.createdAt)).limit(1);
  return row?.at ?? new Date(now.getTime() - 86_400_000);
}
