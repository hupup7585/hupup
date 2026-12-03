/**
 * The free Cloudflare scheduler's timing (O-01 / OT-07, Hark for Abraham, Dec 2, 2026). One place for it: the live build
 * (scripts/deploy-setup.ts), the hand-deploy file (cloudflare/wrangler.scheduler.toml, checked by a test) and the Admin
 * choice (All Settings > schedulerCron, System status). Default = today's live value, every 5 minutes: held texts, the
 * phone hang-up checks, address re-checks and the Sola watch need a call every 5 minutes; the full jobs still run every
 * 3 hours inside the site. "Every 3 hours" (the Nov 26 choice) makes those 5-minute checks 3-hour checks.
 * A change takes effect at the next live build (the build sets the Worker's schedule).
 */
export const SCHEDULER_CRONS = {
  "*/5 * * * *": "Every 5 minutes (today)",
  "0 */3 * * *": "Every 3 hours (fewer database wake-ups; hang-up checks, Sola watch and address re-checks run only every 3 hours)",
} as const;
export type SchedulerCron = keyof typeof SCHEDULER_CRONS;
export const SCHEDULER_CRON_DEFAULT: SchedulerCron = "*/5 * * * *";
export function schedulerCronOf(raw: unknown): SchedulerCron {
  const v = String(raw ?? "").trim();
  return v in SCHEDULER_CRONS ? (v as SchedulerCron) : SCHEDULER_CRON_DEFAULT;
}
