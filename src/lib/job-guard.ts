import { and, desc, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan CR-3.2-4 + CR-19-5 (Complete spec p.5 and p.16; approved by Abraham Dec 3, 2026, 1:39 PM ET): a safer job
 * runner, behind jobGuardOn (All Settings, System, Off = as today).
 * 1. One at a time: a job already running (started in the last 15 minutes and not finished) is not started again, so
 *    two scheduler calls at once never run the same job twice.
 * 2. Stopped: after jobStopAfterFails failed runs in a row (3 to start) the job is Stopped and is skipped until the
 *    Owner presses Run Again on System Status (a run by hand still goes; when it works the job starts again).
 * Logged: job.stopped (once, when it stops) and job.restarted.
 */
type St = Record<string, unknown> | null | undefined;
export const jobGuardOn = (st: St) => st?.jobGuardOn === true;
export function stopAfter(st: St): number {
  const n = Math.round(Number(st?.jobStopAfterFails));
  return Number.isFinite(n) && n >= 2 && n <= 20 ? n : 3;
}
export const BY_HAND = "(run again by hand)";
export const LEASE_MINUTES = 15;
const leaseKey = (base: string) => `jobLease:${base}`;
const nameMatch = (base: string) => sql`(${schema.jobRuns.name} = ${base} OR ${schema.jobRuns.name} LIKE ${`${base} (%`})`;

/** Takes the job's one-at-a-time lease; false = it is already running. */
export async function takeLease(base: string): Promise<boolean> {
  const k = leaseKey(base);
  const r = await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${k}, '"running"'::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET updated_at = now() WHERE app_settings.updated_at < now() - make_interval(mins => ${LEASE_MINUTES}::int) RETURNING key`);
  return r.rows.length > 0;
}
export async function releaseLease(base: string) {
  await db.delete(schema.appSettings).where(eq(schema.appSettings.key, leaseKey(base)));
}

async function lastRestart(base: string): Promise<Date | null> {
  const [r] = await db
    .select({ at: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "job.restarted"), eq(schema.auditLog.entityType, "job"), eq(schema.auditLog.entityId, base)))
    .orderBy(desc(schema.auditLog.createdAt))
    .limit(1);
  return r?.at ?? null;
}

/** Stopped = the last N runs since the last restart all failed. */
export async function isStopped(base: string, st: St): Promise<boolean> {
  const n = stopAfter(st);
  const since = await lastRestart(base);
  const rows = await db
    .select({ ok: schema.jobRuns.ok })
    .from(schema.jobRuns)
    .where(since ? and(nameMatch(base), gt(schema.jobRuns.startedAt, since)) : nameMatch(base))
    .orderBy(desc(schema.jobRuns.startedAt), desc(schema.jobRuns.id))
    .limit(n);
  return rows.length >= n && rows.every((r) => r.ok === false);
}

/** The Stopped jobs (for System Status), by base name. */
export async function stoppedJobs(st: St): Promise<string[]> {
  if (!jobGuardOn(st)) return [];
  const names = await db.selectDistinct({ name: schema.jobRuns.name }).from(schema.jobRuns).where(eq(schema.jobRuns.ok, false));
  const { jobBase } = await import("@/lib/job-settings");
  const out: string[] = [];
  for (const b of [...new Set(names.map((r) => jobBase(r.name)))].sort()) if (await isStopped(b, st)) out.push(b);
  return out;
}

/** After a run by hand that worked: the job starts again (logged). */
export async function markRestarted(base: string, byUserId: number | null) {
  await db.insert(schema.auditLog).values({ userId: byUserId, action: "job.restarted", entityType: "job", entityId: base });
}

/** Once, when a job becomes Stopped (logged; the failure email is already sent by runJob). */
export async function noteStoppedOnce(base: string, st: St) {
  if (!(await isStopped(base, st))) return;
  const since = await lastRestart(base);
  const [already] = await db
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "job.stopped"), eq(schema.auditLog.entityId, base), since ? gt(schema.auditLog.createdAt, since) : sql`true`))
    .limit(1);
  if (!already) await db.insert(schema.auditLog).values({ userId: null, action: "job.stopped", entityType: "job", entityId: base, after: { after: stopAfter(st) } });
}

/** Wraps a job run: skipped while Stopped (unless by hand) or already running; the lease is always given back. */
export async function guarded<T>(name: string, st: St, run: () => Promise<T | null>): Promise<T | null> {
  if (!jobGuardOn(st)) return run();
  const { jobBase } = await import("@/lib/job-settings");
  const base = jobBase(name);
  if (!name.endsWith(BY_HAND) && (await isStopped(base, st))) return null;
  if (!(await takeLease(base))) return null;
  try {
    return await run();
  } finally {
    await releaseLease(base).catch(() => null);
    await noteStoppedOnce(base, st).catch(() => null);
  }
}
