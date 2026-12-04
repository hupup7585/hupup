/**
 * CR-B33 and CR-B148 (register proof pass, Dec 3, 2026): every scheduled automation in one list, behind
 * automationListOn (Off): name, schedule, on or off (the kill switch is the Jobs list, System Status), who is told when
 * it fails, last run, runs and failures in the last 7 days, extra tries used, and the last error. Read only.
 * Message triggers keep their own page (Messages and Triggers), with their words' versions in settings history.
 */
import { gte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { JOB_LIST, isJobOff, jobBase, jobEveryHours } from "@/lib/job-settings";

export type Automation = { name: string; schedule: string; on: boolean; locked: boolean; tellOnFailure: string; lastRun: Date | null; lastOk: boolean | null; runs: number; failures: number; retries: number; lastError: string | null };

export async function automations(st: Record<string, unknown>, now = new Date()): Promise<Automation[]> {
  const rows = await db.select({ name: schema.jobRuns.name, at: schema.jobRuns.startedAt, ok: schema.jobRuns.ok, attempts: schema.jobRuns.attempts, error: schema.jobRuns.error }).from(schema.jobRuns).where(gte(schema.jobRuns.startedAt, new Date(now.getTime() - 7 * 86400_000))).limit(20000);
  const every = jobEveryHours(st);
  const tell = String(st.jobFailureEmails ?? "").trim() || "the Owner's email";
  return JOB_LIST.map((j) => {
    const mine = rows.filter((r) => jobBase(r.name) === j.name).sort((a, b) => b.at.getTime() - a.at.getTime());
    const last = mine[0];
    return {
      name: j.name,
      schedule: every[j.name] ? `every ${every[j.name]} hours` : "every scheduled run",
      on: !isJobOff(j.name, st),
      locked: Boolean(j.locked),
      tellOnFailure: tell,
      lastRun: last?.at ?? null,
      lastOk: last ? last.ok : null,
      runs: mine.length,
      failures: mine.filter((r) => r.ok === false).length,
      retries: mine.reduce((n, r) => n + Math.max(0, (r.attempts ?? 1) - 1), 0),
      lastError: mine.find((r) => r.ok === false)?.error ?? null,
    };
  });
}
