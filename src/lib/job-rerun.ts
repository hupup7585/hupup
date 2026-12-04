/**
 * O18 (Phase 1; Complete Rental System p16 "re-run a failed job"): the Owner can run a failed job again from System
 * Status > Timed Jobs (setting "jobRerunButtons", off = today). Only jobs that are safe to run twice are listed: each
 * one checks what is due and does nothing when nothing is. The run goes through runJob (tries, history, the job's own
 * on/off switch).
 */
export const RERUNNABLE: Record<string, () => Promise<unknown>> = {
  "Held texts": async () => (await import("@/lib/sms")).processHeldPromotions(),
  "Held promotional texts": async () => (await import("@/lib/sms")).processHeldPromotions(),
  "Scheduled emails": async () => (await import("@/lib/inbox")).sendScheduledEmails(),
  "Address re-checks": async () => (await import("@/lib/address-checks")).runAddressChecks(),
  "Release ended holds": async () => (await import("@/lib/orders")).releaseExpired(),
  "Staff holds whose time is up": async () => (await import("@/lib/staff-hold")).expireStaffHolds(),
  "Phone hang-up checks": async () => (await import("@/lib/hangup-checks")).runHangupChecks(),
  "Voicemail alerts safety net": async () => (await import("@/lib/voicemail")).notifyStragglers(),
  "New-device alerts held for Shabbos": async () => (await import("@/lib/known-devices")).sendPendingDeviceAlerts(),
};

export async function canRerun(name: string): Promise<boolean> {
  const { jobBase } = await import("@/lib/job-settings");
  return jobBase(name) in RERUNNABLE;
}

/** Runs the job again now; "off" when the switch is off, "unknown" for a job not on the list. */
export async function rerunJob(name: string, byUserId: number | null): Promise<"ran" | "failed" | "off" | "unknown"> {
  const { getSettings } = await import("@/lib/settings");
  if ((await getSettings() as unknown as Record<string, unknown>).jobRerunButtons !== true) return "off";
  const { jobBase } = await import("@/lib/job-settings");
  const base = jobBase(name);
  const fn = RERUNNABLE[base];
  if (!fn) return "unknown";
  const { runJob } = await import("@/lib/jobs");
  const { db, schema } = await import("@/lib/db");
  await db.insert(schema.auditLog).values({ userId: byUserId, action: "job.rerun", entityType: "job", entityId: base, after: { name } }).catch(() => null);
  let failed = false;
  await runJob(`${base} (run again by hand)`, async () => {
    try {
      return await fn();
    } catch (e) {
      failed = true;
      throw e;
    }
  }, { tries: 1 });
  // new plan CR-3.2-4 (jobGuardOn, Off): a Stopped job that worked when run by hand starts again
  if (!failed && (await import("@/lib/job-guard")).jobGuardOn((await getSettings()) as unknown as Record<string, unknown>)) await (await import("@/lib/job-guard")).markRestarted(base, byUserId);
  return failed ? "failed" : "ran";
}
