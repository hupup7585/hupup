import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

/**
 * Plan O60 (Dec 3, 2026; Complete Rental System p18-21 "usage meter and budget alerts"): the Owner gets one email when a
 * service reaches 50%, 75% and 90% of its limit this month (setting "budgetAlertsOn", off = today). Free limits
 * (Abraham's option a, "$0 over today's bills"): the database (1 GB) and emails (Resend's 3,000 a month). Texts are paid
 * per use, so they alert only against a dollar amount Abraham sets (textBudgetDollars, blank = no text alert; option b).
 * Read only: nothing is stopped or bought. Text costs are estimates from Twilio's list prices; the Twilio bill is exact.
 */
export const BUDGET_STEPS = [50, 75, 90] as const;
export const RESEND_FREE_MONTH = 3000;

export type Meter = { id: "database" | "emails" | "texts"; label: string; used: number; limit: number; unit: string };

export function dollarsOf(v: unknown): number | null {
  const s = String(v ?? "").trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n <= 100_000 ? n : null;
}
export const checkBudgetDollars = (v: string) => (!v.trim() || dollarsOf(v) !== null ? null : "Write a dollar amount such as 25 or 25.50, or leave it blank (no text budget).");

/** The highest step reached (50, 75 or 90), or null. */
export function stepReached(used: number, limit: number): number | null {
  if (!(limit > 0)) return null;
  const pct = (used / limit) * 100;
  return [...BUDGET_STEPS].reverse().find((s) => pct >= s) ?? null;
}

const MONTH = sql`date_trunc('month', now() AT TIME ZONE 'America/New_York') AT TIME ZONE 'America/New_York'`;

export async function meters(s: Record<string, unknown>): Promise<Meter[]> {
  const { DB_PLAN_BYTES } = await import("@/lib/usage-display");
  const { SMS_SEGMENT_COST, MMS_COST } = await import("@/lib/promo-text");
  const one = async (q: ReturnType<typeof sql>) => Number(((await db.execute(q)).rows[0] as { v?: unknown } | undefined)?.v ?? 0);
  const out: Meter[] = [
    { id: "database", label: "Database (Neon free plan)", used: await one(sql`SELECT pg_database_size(current_database())::bigint AS v`), limit: DB_PLAN_BYTES, unit: "bytes" },
    { id: "emails", label: "Emails this month (Resend free plan)", used: await one(sql`SELECT count(*)::int AS v FROM inbox_replies WHERE sent AND created_at >= ${MONTH}`), limit: RESEND_FREE_MONTH, unit: "emails" },
  ];
  const textBudget = dollarsOf(s.textBudgetDollars);
  if (textBudget !== null) {
    const cost = await one(sql`SELECT COALESCE(sum(CASE WHEN jsonb_array_length(media_urls) > 0 THEN ${MMS_COST}::numeric
      ELSE (CASE WHEN length(body) <= 160 THEN 1 ELSE ceil(length(body) / 153.0) END) * ${SMS_SEGMENT_COST}::numeric END), 0)::float AS v
      FROM messages WHERE direction = 'out' AND twilio_sid IS NOT NULL AND created_at >= ${MONTH}`);
    out.push({ id: "texts", label: "Texts this month (estimate)", used: Math.round(cost * 100) / 100, limit: textBudget, unit: "dollars" });
  }
  return out;
}

const show = (m: Meter, n: number) => (m.unit === "bytes" ? `${(n / 1_048_576).toFixed(0)} MB` : m.unit === "dollars" ? `$${n.toFixed(2)}` : `${n}`);

/** Run with the full jobs: one email per service per step per month (a failed email is tried again next run). */
export async function runBudgetAlerts(now = new Date()): Promise<{ emailed: number } | null> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as unknown as Record<string, unknown>;
  if (s.budgetAlertsOn !== true) return null;
  const month = now.toLocaleDateString("en-CA", { timeZone: "America/New_York" }).slice(0, 7);
  let emailed = 0;
  for (const m of await meters(s)) {
    const step = stepReached(m.used, m.limit);
    if (step === null) continue;
    const key = `budgetAlert:${m.id}:${month}:${step}`;
    const claimed = await db.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${key}, to_jsonb(${now.toISOString()}::text), now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now() WHERE app_settings.value = to_jsonb('failed'::text) RETURNING key`);
    if (!claimed.rows.length) continue;
    const { sendEmail } = await import("@/lib/notify");
    const { config } = await import("@/lib/config");
    const r = await sendEmail(
      config.adminEmail(),
      `Hup Up Attractions: ${m.label} at ${step}%`,
      `${m.label}: ${show(m, m.used)} of ${show(m, m.limit)} (${Math.floor((m.used / m.limit) * 100)}%).\n\nNothing was stopped and nothing was bought. You get one email at 50%, 75% and 90% each month.\n${config.baseUrl()}/admin/status`,
      [],
      { kind: "auto" },
    );
    if (r.sent) emailed++;
    else await db.execute(sql`UPDATE app_settings SET value = to_jsonb('failed'::text), updated_at = now() WHERE key = ${key}`);
  }
  return { emailed };
}
