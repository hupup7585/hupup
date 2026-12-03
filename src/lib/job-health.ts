import { desc, gte } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * O-03 (deep check, Dec 2, 2026): each scheduled job's last run in the last 7 days, for the Dashboard card (switch
 * dashboardJobHealth, off by default). Failed jobs first, then jobs not run for over 6 hours, then the rest by name.
 */
export type JobHealth = { name: string; at: Date; ok: boolean | null; error: string | null; stale: boolean };
export const STALE_HOURS = 6;

export async function jobHealth(now = new Date()): Promise<JobHealth[]> {
  const rows = await db
    .select({ name: schema.jobRuns.name, at: schema.jobRuns.startedAt, ok: schema.jobRuns.ok, error: schema.jobRuns.error })
    .from(schema.jobRuns)
    .where(gte(schema.jobRuns.startedAt, new Date(now.getTime() - 7 * 86400_000)))
    .orderBy(desc(schema.jobRuns.startedAt))
    .limit(2000);
  const last = new Map<string, JobHealth>();
  for (const r of rows) if (!last.has(r.name)) last.set(r.name, { ...r, stale: now.getTime() - r.at.getTime() > STALE_HOURS * 3600_000 });
  const rank = (j: JobHealth) => (j.ok === false ? 0 : j.stale ? 1 : 2);
  return [...last.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}
