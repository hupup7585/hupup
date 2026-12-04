import { and, eq, gte } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New-plan item A846 (Complete Rental System A-846, Dec 3, 2026): staff report a problem with the system from Admin
 * (Report a Problem, every role, only while bugReportOn is on; off = as today). Each report goes in the problems log
 * (System Status), the Activity log, and an email to the Owner. At most 10 a day per person.
 */
export const BUG_REPORT_ACTION = "staff.bug_report";
export const BUG_REPORTS_PER_DAY = 10;

export type BugReportResult = { ok: true } | { ok: false; error: "empty" | "long" | "limit" };

export async function fileBugReport(staff: { userId: number | null; name: string; role: string }, input: { what: string; where: string }, now = new Date()): Promise<BugReportResult> {
  const what = input.what.trim();
  const where = input.where.replace(/\s+/g, " ").trim().slice(0, 200);
  if (!what) return { ok: false, error: "empty" };
  if (what.length > 2000) return { ok: false, error: "long" };
  const today = await db
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, BUG_REPORT_ACTION), eq(schema.auditLog.entityId, String(staff.userId ?? staff.name)), gte(schema.auditLog.createdAt, new Date(now.getTime() - 86_400_000))));
  if (today.length >= BUG_REPORTS_PER_DAY) return { ok: false, error: "limit" };
  await db.insert(schema.auditLog).values({ userId: staff.userId, action: BUG_REPORT_ACTION, entityType: "bug_report", entityId: String(staff.userId ?? staff.name), after: { what, where }, createdAt: now });
  const { logProblem } = await import("@/lib/error-log");
  await logProblem(`Staff report from ${staff.name} (${staff.role})${where ? ` on ${where}` : ""}`, what);
  const { sendEmail } = await import("@/lib/notify");
  const { config } = await import("@/lib/config");
  if (config.adminEmail()) await sendEmail(config.adminEmail(), `Hup Up Attractions: ${staff.name} reported a problem`, `${staff.name} (${staff.role}) reported a problem${where ? ` on ${where}` : ""}:\n\n${what}\n\nSystem Status lists it with the other problems.\n${config.baseUrl()}/admin/status`, [], { kind: "auto" }).catch(() => undefined);
  return { ok: true };
}

export const BUG_REPORT_ERRORS = { empty: "Write what happened first.", long: "Keep it under 2,000 characters.", limit: `You can send up to ${BUG_REPORTS_PER_DAY} reports a day. Call the Owner if it is urgent.` } as const;
