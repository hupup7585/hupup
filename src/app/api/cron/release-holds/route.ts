import { cronAuthorized } from "@/lib/cron-auth";
import { releaseExpired } from "@/lib/orders";
import { notifyStragglers } from "@/lib/voicemail";
import { sendJoinInvites } from "@/lib/join-invite";
import { runJob } from "@/lib/jobs";
import { backupFileName, buildBackup } from "@/lib/backup";
import { config } from "@/lib/config";
import { sendEmail } from "@/lib/notify";

/** Sundays (New York time): a full backup to the Owner by email; too big to attach means a download link instead. */
async function weeklyBackupEmail(now = new Date()) {
  // item 70: the backup day is the Owner's (System status > Jobs; Sunday to start); audit Dec 2: never on Shabbos or
  // Yom Tov, it waits for the next open day
  const js = await import("@/lib/job-settings");
  const want = js.backupDay(await js.jobSettings());
  const sms = await import("@/lib/sms");
  await sms.refreshSmsCalendar();
  const how = ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>).backupHowOften; // O23
  if (!js.backupDueHow(how, now, want, (d) => sms.restNow(d))) return { skipped: how === "daily" ? "Shabbos/Yom Tov" : `not ${want} or Shabbos/Yom Tov` };
  const period = how === "daily" ? "daily" : "weekly";
  const to = config.adminEmail();
  if (!to) return { skipped: "no Owner email" };
  const b = await buildBackup(now);
  const checked = await (await import("@/lib/backup-check")).checkAfterBackup(b.gz, b.sizes); // O24 (switch, off by default)
  if (checked && !checked.ok) throw new Error(`The backup check found a problem: ${checked.problems.slice(0, 3).join("; ")}. No backup was sent.`);
  // O-15 / O-16 (deep check, Dec 2, 2026): all off (the default) = exactly today's email
  const { backupOptions, storeBackup, FILES_KEEP_WEEKS_DEFAULT } = await import("@/lib/backup-store");
  const o = await backupOptions();
  // Books deep check B-14 (Dec 3, 2026): the Books files (receipts, certificates) too, only with that option on
  const books = await (await import("@/lib/books-files-backup")).booksFilesForBackupEmail(now, config.baseUrl());
  if (!o.keepWeeks && !o.filesOn && !o.lockOn) {
    const fits = b.gz.length <= 8 * 1024 * 1024;
    const booksFit = Boolean(books?.attachment) && fits && b.gz.length + Buffer.byteLength(books!.attachment!.content, "base64") <= 8 * 1024 * 1024;
    const booksText = books ? `\n\n${books.attachment && !booksFit ? `Books files (receipts and certificates): too big to attach with the backup this week. Download them here:\n${config.baseUrl()}/api/admin/books/files-backup` : books.text}` : "";
    const text = `Your ${period} backup of Hup Up Attractions: ${b.tables} tables, ${b.rows} rows.\n\n${fits ? "It is attached. Keep it somewhere safe." : "It is too big to attach this week. Download it here:"}\n${config.baseUrl()}/api/admin/backup${booksText}\n\nKeys, passwords and sign-in codes are never in the backup.`;
    const attachments = [...(fits ? [{ filename: backupFileName(now), content: b.gz.toString("base64") }] : []), ...(booksFit ? [books!.attachment!] : [])];
    const r = await sendEmail(to, `Hup Up Attractions: ${period} backup`, text, attachments, { kind: "backup" });
    if (!r?.sent) throw new Error("The backup email could not be sent.");
    return { sent: true, bytes: b.gz.length, tables: b.tables, rows: b.rows };
  }
  const password = process.env.BACKUP_PASSWORD ?? "";
  if (o.lockOn && password.length < 12) throw new Error("Backups are set to be locked with a password, but BACKUP_PASSWORD (API Keys page, at least 12 characters) is not set. No backup was sent unlocked.");
  const { lockBackup, buildFilesBackup, sizeReport } = await import("@/lib/backup");
  const lockedNote = o.lockOn ? "\n\nThe backup is locked with your backup password (BACKUP_PASSWORD on the API Keys page). To open it, restore it with that password; without it nobody can read it." : "";
  const file = o.lockOn ? await lockBackup(b.gz, password) : b.gz;
  const name = `${backupFileName(now)}${o.lockOn ? ".locked" : ""}`;
  const lines: string[] = [];
  let attach = false;
  if (o.keepWeeks) {
    await storeBackup(name, "data", file, o.keepWeeks, now);
    lines.push(`It is kept in storage (the last ${o.keepWeeks} weeks). Download it here:\n${config.baseUrl()}/api/admin/backup/stored?name=${name}`);
  } else {
    attach = file.length <= 8 * 1024 * 1024;
    lines.push(attach ? "It is attached. Keep it somewhere safe." : `It is too big to attach this week. Download it here:\n${config.baseUrl()}/api/admin/backup`);
  }
  let files: { bytes: number; rows: number } | null = null;
  if (o.filesOn) {
    const f = await buildFilesBackup(now);
    const fname = `hupup-files-${backupFileName(now).replace(/^hupup-backup-/, "")}${o.lockOn ? ".locked" : ""}`;
    const weeks = o.keepWeeks ?? FILES_KEEP_WEEKS_DEFAULT;
    await storeBackup(fname, "files", o.lockOn ? await lockBackup(f.gz, password) : f.gz, weeks, now);
    lines.push(`The files (receipts, certificates, catalog files, pictures, inbox attachments) are backed up too, kept in storage (the last ${weeks} weeks):\n${config.baseUrl()}/api/admin/backup/stored?name=${fname}\n${sizeReport(f.sizes) || "No files yet."}`);
    files = { bytes: f.gz.length, rows: f.rows };
  } else if (books) {
    // B-14 with the O-15/16 options: the Books files by their download link (never unlocked next to a locked backup)
    lines.push(`Books files (receipts and certificates): download them here:\n${config.baseUrl()}/api/admin/books/files-backup`);
  }
  const text = `Your ${period} backup of Hup Up Attractions: ${b.tables} tables, ${b.rows} rows.\n\n${lines.join("\n\n")}${lockedNote}\n\nKeys, passwords and sign-in codes are never in the backup.`;
  const r = await sendEmail(to, `Hup Up Attractions: ${period} backup`, text, attach ? [{ filename: name, content: file.toString("base64") }] : [], { kind: "backup" });
  if (!r?.sent) throw new Error("The backup email could not be sent.");
  if (files) return { sent: true, bytes: file.length, tables: b.tables, rows: b.rows, files };
  return { sent: true, bytes: file.length, tables: b.tables, rows: b.rows };
}

export const dynamic = "force-dynamic";

/**
 * Daily safety net (Vercel Cron, once a day on the Hobby plan): release expired phone holds and unpaid orders,
 * and send any voicemail alert that never went out (transcription never came back).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  // Code audit L4: no secret set = nobody can run it (like the frequent job)
  if (!cronAuthorized(req.headers.get("authorization"), secret)) {
    return new Response("Unauthorized", { status: 401 });
  }
  // Plan step 3 (Abraham, Nov 15, 2026): every job is logged, retried up to 3 times, and the Owner is emailed if it still fails
  const released = await runJob("Release ended holds", () => releaseExpired());
  await runJob("Staff holds whose time is up", async () => (await import("@/lib/staff-hold")).expireStaffHolds()); // Nov 26, 2026
  const voicemailAlerts = await runJob("Voicemail alerts safety net", () => notifyStragglers());
  // JOIN invitation: switched off until Abraham picks the wording (does nothing while off).
  const joinInvites = await runJob("JOIN invitations", () => sendJoinInvites());
  const backup = await runJob("Weekly backup by email", () => weeklyBackupEmail());
  // Gap review (Nov 26, 2026): texts and emails that failed in the last 24 hours, to the Owner when there are any
  // New plan WF-13-6: staff whose time-limited access ended are signed out (does nothing while the switch is off)
  await runJob("Time-limited staff access", async () => (await import("@/lib/staff-access")).endExpiredAccess());
  // New plan WF-6-1: scheduled catalog prices that start today (does nothing while "Scheduled price changes" is off)
  await runJob("Scheduled prices", async () => (await import("@/lib/product-prices")).applyDuePrices());
  // O-21: the error log (kept 60 days) and the Owner's daily problems summary (off by default)
  await runJob("Problems summary and error log clean-up", async () => (await import("@/lib/error-log")).dailyProblems());
  const failedSends = await runJob("Failed texts and emails report", async () => (await import("@/lib/ops-alerts")).failedSendsReport());
  // Deep check Dec 2 item 28: one email a day listing slow or failed phone steps (only when the list has any)
  await runJob("Old call recordings (Owner's keep days; 0 = keep)", async () => (await import("@/lib/call-recording")).removeOldCallRecordings()); // new plan C3
  await runJob("Slow or failed phone steps email", async () => (await import("@/lib/phone-health")).emailProblemSummary());
  // Books deep check B-41 (Dec 3, 2026): the daily money summary for the day before (Off until turned on in Owner alerts)
  const dailyMoney = await runJob("Daily money summary", async () => (await import("@/lib/books-daily-summary")).sendDailySummaries());
  // Admin idea #2 (owner_day_summary alert, Off): yesterday's orders, money, calls and problems in one email
  const ownerDay = await runJob("Owner daily summary", async () => (await import("@/lib/owner-day-summary")).sendOwnerDaySummary());
  // Books deep check BK-09: the weekly list of orders missing from the books (Off until chosen in Books Options)
  const missingOrders = await runJob("Orders missing from the books", async () => (await import("@/lib/books-missing-orders")).weeklyMissingOrdersEmail());
  // Books request B-20 (Dec 3, 2026): balances due after a deposit, to the Owner only (does nothing while deposits are off)
  const depositBalances = await runJob("Balance due after a deposit", async () => (await import("@/lib/deposit-balance")).depositBalanceReminders());
  // Complete Rental System #75-#79: the customer's payment reminder emails (messages only; nothing while the switch is Off)
  const paymentReminders = await runJob("Payment reminders", async () => (await import("@/lib/payment-reminders")).paymentReminders());
  // Books Spec P3-16 (Dec 3, 2026): the reports the Owner chose in Books Options, weekly or monthly (none until set)
  const reportEmails = await runJob("Scheduled Books report emails", async () => (await import("@/lib/books-report-emails")).sendScheduledReports());
  // Q17 (built, Off): the Owner's Books alerts by email once a day (nothing until chosen in Books Options)
  const alertsEmail = await runJob("Books alerts email", async () => (await import("@/lib/books-alerts-email")).sendAlertsEmail());
  return Response.json({ released, voicemailAlerts, joinInvites, backup: Boolean(backup), failedSends, dailyMoney, ownerDay, missingOrders, depositBalances, paymentReminders, reportEmails, alertsEmail });
}
