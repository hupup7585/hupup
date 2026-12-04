/**
 * Timed jobs and the Neon free plan (Abraham, Nov 26, 2026, 12:00 PM and 1:28 PM ET). The free scheduler calls
 * /api/cron/frequent every 5 minutes; the jobs touch the database only at the start of every third hour (00:00, 03:00,
 * 06:00 ... UTC), so the database can sleep in between when nobody uses the system. Keeping any one job hourly would
 * keep the database waking every hour, which cancels the saving; so the two jobs where lateness could matter (the
 * voicemail alert safety net and scheduled emails) ALSO run whenever the database is already awake from real use (a
 * call, an Admin page, the payment page), at most once every 10 minutes per server, which adds no wake-ups.
 */
export const RUN_EVERY_HOURS = 3;
export const RUN_WINDOW_MINUTES = 5;
/** Kept for the tests and the hourly wording elsewhere: the cron runs every RUN_EVERY_HOURS hours. */
export const RUN_EVERY_MINUTES = RUN_EVERY_HOURS * 60;

export function dueNow(now = new Date()): boolean {
  return now.getUTCHours() % RUN_EVERY_HOURS === 0 && now.getUTCMinutes() < RUN_WINDOW_MINUTES;
}

/*
 * O-02 (Hark for Abraham, Dec 2, 2026): a missed window no longer skips a whole batch. After each full run the time of
 * the next one is kept in the same free Cloudflare storage file the wake flags use ("full-jobs"); any 5-minute call at
 * or after that time runs the batch (catch-up), and the next time is written only after the batch finishes. Never twice
 * in one period: the next time is always the next period boundary after the run. Without that file (no storage, or the
 * very first run) the window rule above decides, exactly as before. The period is System status > Jobs > "Full jobs
 * every (hours)" (fullJobsEveryHours, default 3 = today).
 */
export const FULL_JOB_HOURS = [1, 2, 3, 4, 6, 8, 12, 24] as const;
export function fullHoursOf(raw: unknown): number {
  const n = Number(String(raw ?? "").trim());
  return (FULL_JOB_HOURS as readonly number[]).includes(n) ? n : RUN_EVERY_HOURS;
}
/** The next period boundary (UTC hour divisible by `hours`, minute 0) strictly after `now`. */
export function nextFullRun(now: Date, hours: number): Date {
  const d = new Date(now);
  d.setUTCMinutes(0, 0, 0);
  do d.setUTCHours(d.getUTCHours() + 1);
  while (d.getUTCHours() % hours !== 0);
  return d;
}
/** Are the full jobs due? The stored next-run time when there is one (catch-up), else the window (today). No database. */
export async function fullJobsDue(now = new Date()): Promise<boolean> {
  const { wakeAt } = await import("@/lib/wake-flags");
  const at = await wakeAt("full-jobs");
  return at ? at.getTime() <= now.getTime() : dueNow(now);
}
/** After a full batch finished: the next one is due at the next boundary. */
export async function markFullJobsDone(now = new Date(), hours = RUN_EVERY_HOURS): Promise<void> {
  const { armWake } = await import("@/lib/wake-flags");
  await armWake("full-jobs", nextFullRun(now, hours));
}

/** The jobs, in plain words, with their timing (shown on the status page and in the reply to Abraham). */
export const TIMED_JOBS = [
  { name: "Release ended holds", every: "Every 3 hours", why: "Tidy-up only: a phone or payment-link hold stops blocking stock the moment it ends." },
  { name: "Voicemail alerts safety net", every: "Every 3 hours, and whenever the system is already in use", why: "Only retries an alert that failed; the normal alert goes out the moment the message is left." },
  { name: "Erase deleted voicemails after 30 days", every: "Every 3 hours", why: "Nothing waits on it." },
  { name: "Held promotional texts", every: "Every 3 hours", why: "Promotional texts held for quiet hours go out up to 3 hours after quiet hours end; consent and quiet hours are checked again before each one." },
  { name: "Address re-checks", every: "Every 3 hours, and whenever one is due: every 15 minutes for the first hour, then hourly (Delivery settings)", why: "Houses no map service could place are checked again; a small file on free Cloudflare storage says when, so the database wakes only then." },
  { name: "Scheduled emails", every: "Every 3 hours, and whenever the system is already in use", why: "An email scheduled for a set time goes out within minutes while anyone uses the system, and within 3 hours otherwise." },
] as const;

/* ---- run the two time-sensitive jobs while the database is awake anyway ---- */
const AWAKE_EVERY_MS = 10 * 60_000;
let lastAwakeRun = 0;

/** Call from a request that already uses the database. Runs at most once every 10 minutes per server, after the reply. */
export async function runWhileAwake(): Promise<void> {
  if (process.env.VITEST && !process.env.RUN_WHILE_AWAKE_TEST) return;
  const now = Date.now();
  if (now - lastAwakeRun < AWAKE_EVERY_MS) return;
  lastAwakeRun = now;
  const { runJob } = await import("@/lib/jobs");
  const { notifyStragglers } = await import("@/lib/voicemail");
  const { sendScheduledEmails } = await import("@/lib/inbox");
  await runJob("Voicemail alerts safety net (while in use)", () => notifyStragglers());
  await runJob("Scheduled emails (while in use)", () => sendScheduledEmails());
  await runJob("Order emails held for Shabbos (while in use)", async () => (await import("@/lib/held-emails")).sendHeldEmails());
  // Q24: Sola checks after a caller hung up during a phone card payment, when due
  await runJob("Phone hang-up checks (while in use)", async () => (await import("@/lib/hangup-checks")).runHangupChecks());
  // Payments deep check Dec 2 item 1.3 (Admin switch, Off by default): phone card charges not on any order
  await runJob("Unmatched phone charges (while in use)", async () => (await import("@/lib/unmatched-phone-charges")).runUnmatchedPhoneChargeReport());
  // Sola word listener (solaWordsOn, Off): tries paid on Sola's spoken approval matched against Sola's report
  // P1 item 3: the Sola helper key changes by itself every solaListenKeyDays days
  await runJob("Sola helper key change (while in use)", async () => (await import("@/lib/sola-listen-key")).rotateListenKeyIfDue((await (await import("@/lib/settings")).getSettings()) as never));
  await runJob("Sola word listener safety check (while in use)", async () => (await import("@/lib/sola-words")).runHeardChecks());
  // Payments deep check Dec 2 items 19, 20, 22, 24 (each Off by default): only what is switched on and due runs
  await runJob("Payment checks (while in use)", async () => (await import("@/lib/payments-daily")).runPaymentsDaily());
}
/** For tests: forget the last run. */
export function resetWhileAwake() {
  lastAwakeRun = 0;
}
