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
  if (!js.backupDue(now, want, (d) => sms.restNow(d))) return { skipped: `not ${want} or Shabbos/Yom Tov` };
  const to = config.adminEmail();
  if (!to) return { skipped: "no Owner email" };
  const b = await buildBackup(now);
  const fits = b.gz.length <= 8 * 1024 * 1024;
  // Books deep check B-14 (Dec 3, 2026): the Books files (receipts, certificates) too, only with that option on
  const files = await (await import("@/lib/books-files-backup")).booksFilesForBackupEmail(now, config.baseUrl());
  const filesFit = Boolean(files?.attachment) && fits && b.gz.length + Buffer.byteLength(files!.attachment!.content, "base64") <= 8 * 1024 * 1024;
  const filesText = files ? `\n\n${files.attachment && !filesFit ? `Books files (receipts and certificates): too big to attach with the backup this week. Download them here:\n${config.baseUrl()}/api/admin/books/files-backup` : files.text}` : "";
  const text = `Your weekly backup of Hup Up Attractions: ${b.tables} tables, ${b.rows} rows.\n\n${fits ? "It is attached. Keep it somewhere safe." : "It is too big to attach this week. Download it here:"}\n${config.baseUrl()}/api/admin/backup${filesText}\n\nKeys, passwords and sign-in codes are never in the backup.`;
  const attachments = [...(fits ? [{ filename: backupFileName(now), content: b.gz.toString("base64") }] : []), ...(filesFit ? [files!.attachment!] : [])];
  const r = await sendEmail(to, "Hup Up Attractions: weekly backup", text, attachments, { kind: "backup" });
  if (!r?.sent) throw new Error("The backup email could not be sent.");
  return { sent: true, bytes: b.gz.length, tables: b.tables, rows: b.rows };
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
  const failedSends = await runJob("Failed texts and emails report", async () => (await import("@/lib/ops-alerts")).failedSendsReport());
  // Books deep check B-41 (Dec 3, 2026): the daily money summary for the day before (Off until turned on in Owner alerts)
  const dailyMoney = await runJob("Daily money summary", async () => (await import("@/lib/books-daily-summary")).sendDailySummaries());
  // Books deep check BK-09: the weekly list of orders missing from the books (Off until chosen in Books Options)
  const missingOrders = await runJob("Orders missing from the books", async () => (await import("@/lib/books-missing-orders")).weeklyMissingOrdersEmail());
  // Books request B-20 (Dec 3, 2026): balances due after a deposit, to the Owner only (does nothing while deposits are off)
  const depositBalances = await runJob("Balance due after a deposit", async () => (await import("@/lib/deposit-balance")).depositBalanceReminders());
  // Complete Rental System #75-#79: the customer's payment reminder emails (messages only; nothing while the switch is Off)
  const paymentReminders = await runJob("Payment reminders", async () => (await import("@/lib/payment-reminders")).paymentReminders());
  return Response.json({ released, voicemailAlerts, joinInvites, backup: Boolean(backup), failedSends, dailyMoney, missingOrders, depositBalances, paymentReminders });
}
