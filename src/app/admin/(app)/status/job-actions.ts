"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { getSettings, saveSetting } from "@/lib/settings";
import { JOB_LIST, WEEKDAY_NAMES } from "@/lib/job-settings";

const KEYS = ["jobsOff", "backupWeekday", "voicemailKeepDays", "jobFailureEmails", "fullJobsEveryHours"] as const;
export type JobsResult = { ok: boolean; message: string };

/** Item 70 (new plan, Abraham, Dec 2, 2026): System status > Jobs. Owner only, checked, logged; undo below. */
export async function saveJobSettingsAction(v: { off: string[]; backupWeekday: string; voicemailKeepDays: string; emails: string; fullHours?: string }): Promise<JobsResult> {
  const me = await requireOwner("/admin/status");
  const allowed = new Set<string>(JOB_LIST.filter((j) => !j.locked).map((j) => j.name));
  const off = [...new Set((v.off ?? []).map(String))];
  if (off.some((n) => !allowed.has(n))) return { ok: false, message: "That job protects money or bookings and always runs." };
  if (!(WEEKDAY_NAMES as readonly string[]).includes(v.backupWeekday)) return { ok: false, message: "Choose a day for the backup." };
  const days = String(v.voicemailKeepDays ?? "").trim();
  if (!/^\d{1,3}$/.test(days) || Number(days) < 7 || Number(days) > 365) return { ok: false, message: "Keep deleted voicemails 7 to 365 days." };
  const emails = String(v.emails ?? "").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  if (emails.length > 5 || emails.some((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x))) return { ok: false, message: "Up to 5 email addresses, separated by commas, or blank for your own." };
  const before = (await getSettings()) as unknown as Record<string, unknown>;
  const { FULL_JOB_HOURS } = await import("@/lib/cron-schedule");
  const fullHours = v.fullHours === undefined ? String(before.fullJobsEveryHours ?? "3") : String(v.fullHours).trim();
  if (!(FULL_JOB_HOURS as readonly number[]).map(String).includes(fullHours)) return { ok: false, message: "Choose how often the full jobs run." };
  const next: Record<(typeof KEYS)[number], string> = { jobsOff: JSON.stringify(off), backupWeekday: v.backupWeekday, voicemailKeepDays: String(Number(days)), jobFailureEmails: emails.join(", "), fullJobsEveryHours: fullHours };
  const changed: Record<string, [string, string]> = {};
  for (const k of KEYS) {
    if (String(before[k] ?? "") === next[k]) continue;
    await saveSetting(k as never, next[k] as never, me.userId ?? null, "System status: Jobs");
    changed[k] = [String(before[k] ?? ""), next[k]];
  }
  if (Object.keys(changed).length) await db.insert(schema.auditLog).values({ userId: me.userId ?? null, action: "settings.jobs_saved", entityType: "settings", entityId: "jobs", after: changed });
  revalidatePath("/admin/status");
  return { ok: true, message: Object.keys(changed).length ? "Saved the jobs settings." : "No changes." };
}

/** Payments deep check item 23: System status > Sola notices: "Process Again" on a notice that failed. Owner only. */
export async function reprocessSolaNoticeAction(auditId: number): Promise<JobsResult> {
  const me = await requireOwner("/admin/status");
  if (!Number.isInteger(auditId) || auditId <= 0) return { ok: false, message: "That notice is not in the log." };
  const r = await (await import("@/lib/sola-webhook-log")).reprocessSolaNotice(auditId, me.userId ?? null);
  revalidatePath("/admin/status");
  return r;
}

/** PA-14 (c): Owner only, one listed Sola sale from before Nov 29, 7:15 PM recorded on its order. Never a charge. */
export async function recordOldSolaSaleAction(orderId: number, refNum: string): Promise<JobsResult> {
  const me = await requireOwner("/admin/status");
  if (!Number.isInteger(orderId) || orderId <= 0 || !/^[A-Za-z0-9-]{1,40}$/.test(String(refNum))) return { ok: false, message: "That sale is not in the list." };
  const r = await (await import("@/lib/sola-sweep")).recordOldSolaSale(orderId, refNum, me.userId ?? null);
  revalidatePath("/admin/status");
  return r;
}

export async function undoJobSettingsAction(): Promise<JobsResult> {
  const me = await requireOwner("/admin/status");
  const { undoLastSettingsChange } = await import("@/lib/undo-settings");
  const r = await undoLastSettingsChange(KEYS as never, me.userId ?? null, "System status: Jobs");
  revalidatePath("/admin/status");
  if (!r.restored.length) return { ok: false, message: "Nothing has been changed here yet." };
  return { ok: true, message: "The last change was undone." };
}
