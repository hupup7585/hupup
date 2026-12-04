import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDaysISO, kinds, localISO } from "@/lib/jewish-calendar";
import { parseReportEmails, type ReportSchedule } from "@/lib/books-report-emails-parse";

/**
 * Books Spec P3-16 (Abraham, Dec 3, 2026): report emails only after the Owner sets them. Books Options, "Scheduled
 * Report Emails": empty (today) none; else one line per report ("pnl, monthly", "sales-tax, weekly"). The daily job
 * (once a day on the Hobby plan) emails each one to the Owner's Admin email as an Excel file: weekly covers last
 * week (Sunday to Shabbos) and goes on the first day of the week that is not Shabbos or Yom Tov; monthly covers last
 * month. Each report and period goes once (logged; a missed day is sent on the next run). Never sent on Shabbos or
 * Yom Tov. The email is to the Owner only (no customer wording) and each one is in the Activity log like a download.
 */
const LOG = "books.report_email";

export type Period = { from: string; to: string; key: string };

/** The period a schedule covers on a day: the week or month before it. */
export function periodFor(every: ReportSchedule["every"], today: string): Period {
  if (every === "weekly") {
    const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
    const from = addDaysISO(today, -dow - 7);
    return { from, to: addDaysISO(from, 6), key: `week-${from}` };
  }
  const first = `${today.slice(0, 7)}-01`;
  const to = addDaysISO(first, -1);
  return { from: `${to.slice(0, 7)}-01`, to, key: `month-${to.slice(0, 7)}` };
}

export async function scheduledReports(): Promise<ReportSchedule[]> {
  const v = await (await import("@/lib/books-options")).booksOptionNow("booksReportEmails");
  return parseReportEmails(v).list;
}

/** Called by the daily job. */
export async function sendScheduledReports(now = new Date()): Promise<{ sent: string[]; held?: true; off?: true }> {
  const list = await scheduledReports();
  if (!list.length) return { sent: [], off: true };
  const today = localISO(now);
  const k = kinds(today).kinds;
  // Books audit (Dec 4, 2026): also held from candle lighting (a run on a Friday evening or a Yom Tov eve)
  if (k.has("shabbos") || k.has("yomtov") || (await import("@/lib/jewish-calendar")).bookingLock(now).locked) return { sent: [], held: true };
  const { config } = await import("@/lib/config");
  const to = config.adminEmail();
  if (!to) return { sent: [] };
  const { buildBookReport } = await import("@/lib/books-reports");
  const { buildXlsx } = await import("@/lib/xlsx");
  const { sendEmail } = await import("@/lib/notify");
  const sent: string[] = [];
  for (const s of list) {
    const p = periodFor(s.every, today);
    const id = `${s.report}:${p.key}`;
    const [done] = await db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, LOG), eq(schema.auditLog.entityId, id))).limit(1);
    if (done) continue;
    let xlsx: Uint8Array;
    try {
      const sheets = await buildBookReport(s.report, p.from, p.to);
      xlsx = buildXlsx(sheets.map((sh) => ({ name: sh.name, header: sh.header, rows: sh.rows })) as never);
    } catch (e) {
      console.error(`scheduled Books report ${id} failed; tried again on the next daily run`, e); // the others still go
      continue;
    }
    const name = `hup-up-${s.report}-${p.from}-to-${p.to}.xlsx`;
    const r = await sendEmail(to, `Hup Up Attractions: ${s.report} report, ${p.from} to ${p.to}`, `The ${s.every} ${s.report} report from ${p.from} to ${p.to} is attached (Excel).\n\nSet or stop these emails in Bookkeeping, Settings, Books Options, Scheduled Report Emails.\n${config.baseUrl()}/admin/bookkeeping?tab=reports`, [{ filename: name, content: Buffer.from(xlsx).toString("base64") }]);
    if (!r.sent) continue; // tried again on the next daily run
    await db.insert(schema.auditLog).values({ action: LOG, entityType: "books", entityId: id, after: { report: s.report, from: p.from, to: p.to } });
    sent.push(id);
  }
  return { sent };
}

export { parseReportEmails };
