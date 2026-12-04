import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { addDays } from "@/lib/dates";

/**
 * Hotline call analytics for the dashboard (Abraham's priority 7). Read-only, from call_sessions:
 * how many calls, what happened on them, which main-menu keys callers chose, call length and busiest hour.
 * Days and hours are in New York time. Menu-key counts start from Nov 8, 2026 (when key choices began to be recorded).
 */
export const TZ = "America/New_York";

export type CallAnalytics = {
  days: number;
  total: number;
  today: number;
  /** One entry per day in the window, oldest first: { day: "YYYY-MM-DD", calls } */
  byDay: { day: string; calls: number }[];
  outcomes: { booked: number; toStaff: number; voicemail: number; abandonedCart: number; noChoice: number };
  /** Calls where a department or the operator was asked for and no one took the call (closed or no answer) */
  missed: number;
  /** Voicemail messages actually left (recordings saved) */
  voicemailsLeft: number;
  /** Calls that chose each main-menu key at least once */
  keys: Record<string, number>;
  avgSeconds: number | null;
  /** Busiest hour of the day (0-23, New York time) and its call count, or null with no calls */
  busiestHour: { hour: number; calls: number } | null;
};

const num = (v: unknown) => Number(v ?? 0) || 0;

export async function callAnalytics(days = 30, now: Date = new Date()): Promise<CallAnalytics> {
  const since = new Date(now.getTime() - days * 86_400_000);
  // Phone idea #15 (Dec 4, 2026): the Owner's test calls are never counted
  const where = sql`started_at >= ${since.toISOString()}::timestamptz AND started_at <= ${now.toISOString()}::timestamptz AND NOT coalesce((data->>'testCall')::boolean, false)`;
  const localDay = sql`to_char(started_at AT TIME ZONE ${TZ}, 'YYYY-MM-DD')`;
  const todayLocal = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

  const [totals] = (
    await db.execute(sql`
      SELECT count(*)::int AS total,
        count(*) FILTER (WHERE ${localDay} = ${todayLocal})::int AS today,
        count(*) FILTER (WHERE outcome = 'checked_out')::int AS booked,
        count(*) FILTER (WHERE outcome = 'forwarded')::int AS to_staff,
        count(*) FILTER (WHERE outcome = 'voicemail')::int AS voicemail,
        count(*) FILTER (WHERE outcome IN ('dropped', 'carted'))::int AS abandoned,
        count(*) FILTER (WHERE outcome = 'browsing' AND coalesce(jsonb_array_length(data->'menuKeys'), 0) = 0)::int AS no_choice,
        count(*) FILTER (WHERE data ? 'missed')::int AS missed,
        avg(extract(epoch FROM (ended_at - started_at))) FILTER (WHERE ended_at IS NOT NULL) AS avg_seconds
      FROM call_sessions WHERE ${where}`)
  ).rows as Record<string, unknown>[];

  const dayRows = (await db.execute(sql`SELECT ${localDay} AS day, count(*)::int AS calls FROM call_sessions WHERE ${where} GROUP BY 1`)).rows as { day: string; calls: number }[];
  const counts = new Map(dayRows.map((r) => [r.day, num(r.calls)]));
  const byDay: { day: string; calls: number }[] = [];
  // Deep check Nov 29 14:58 V27: count back by calendar days from today's New York date (24-hour steps skipped a day
  // between midnight and 1 AM for 30 days after the spring clock change)
  const todayNy = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  for (let i = days - 1; i >= 0; i--) {
    const d = addDays(todayNy, -i);
    if (!byDay.some((x) => x.day === d)) byDay.push({ day: d, calls: counts.get(d) ?? 0 });
  }

  const keyRows = (
    await db.execute(sql`
      SELECT k AS key, count(DISTINCT call_sid)::int AS calls
      FROM call_sessions, jsonb_array_elements_text(coalesce(data->'menuKeys', '[]'::jsonb)) AS k
      WHERE ${where} GROUP BY k`)
  ).rows as { key: string; calls: number }[];

  const [vm] = (
    await db.execute(sql`SELECT count(*)::int AS n FROM voicemails WHERE created_at >= ${since.toISOString()}::timestamptz AND created_at <= ${now.toISOString()}::timestamptz`)
  ).rows as { n: number }[];

  const [busy] = (
    await db.execute(sql`
      SELECT extract(hour FROM started_at AT TIME ZONE ${TZ})::int AS hour, count(*)::int AS calls
      FROM call_sessions WHERE ${where} GROUP BY 1 ORDER BY 2 DESC, 1 ASC LIMIT 1`)
  ).rows as { hour: number; calls: number }[];

  const avg = totals?.avg_seconds;
  return {
    days,
    total: num(totals?.total),
    today: num(totals?.today),
    byDay,
    outcomes: {
      booked: num(totals?.booked),
      toStaff: num(totals?.to_staff),
      voicemail: num(totals?.voicemail),
      abandonedCart: num(totals?.abandoned),
      noChoice: num(totals?.no_choice),
    },
    missed: num(totals?.missed),
    voicemailsLeft: num(vm?.n),
    keys: Object.fromEntries(keyRows.map((r) => [r.key, num(r.calls)])),
    avgSeconds: avg === null || avg === undefined ? null : Math.round(Number(avg)),
    busiestHour: busy ? { hour: num(busy.hour), calls: num(busy.calls) } : null,
  };
}

/**
 * New plan (Rental spec 10.2 and checklist #26-28, Dec 3, 2026): the extra call statistics, shown on the dashboard only
 * with Admin "callStatsMore" on (off by default). Answered = a staff member pressed 1; answer time = from the first ring
 * to that key (the caller's wait on hold); hung up while ringing = rung, never answered, no voicemail left.
 */
export type StaffCallStats = {
  rung: number;
  answered: number;
  hungUpWhileRinging: number;
  avgAnswerSeconds: number | null;
  perStaff: { phone: string; label: string; answered: number; avgAnswerSeconds: number | null }[];
};

export async function staffCallStats(days = 30, now: Date = new Date()): Promise<StaffCallStats> {
  const since = new Date(now.getTime() - days * 86_400_000);
  const where = sql`started_at >= ${since.toISOString()}::timestamptz AND started_at <= ${now.toISOString()}::timestamptz AND data ? 'firstRingAt' AND NOT coalesce((data->>'testCall')::boolean, false)`;
  const [t] = (
    await db.execute(sql`
      SELECT count(*)::int AS rung,
        count(*) FILTER (WHERE data ? 'answeredAt')::int AS answered,
        count(*) FILTER (WHERE NOT (data ? 'answeredAt') AND outcome <> 'voicemail' AND ended_at IS NOT NULL)::int AS hung_up,
        avg(((data->>'answeredAt')::bigint - (data->>'firstRingAt')::bigint) / 1000.0) FILTER (WHERE data ? 'answeredAt') AS avg_answer
      FROM call_sessions WHERE ${where}`)
  ).rows as Record<string, unknown>[];
  const rows = (
    await db.execute(sql`
      SELECT data->>'answeredBy' AS phone, count(*)::int AS answered,
        avg(((data->>'answeredAt')::bigint - (data->>'firstRingAt')::bigint) / 1000.0) AS avg_answer,
        (array_agg(data->'rang'))[1] AS rang
      FROM call_sessions WHERE ${where} AND data ? 'answeredBy' GROUP BY 1 ORDER BY 2 DESC`)
  ).rows as { phone: string; answered: number; avg_answer: unknown; rang: unknown }[];
  const round = (v: unknown) => (v === null || v === undefined ? null : Math.round(Number(v)));
  const labelOf = (phone: string, rang: unknown) => (Array.isArray(rang) ? (rang as { label?: string; phone?: string }[]).find((r) => r.phone === phone)?.label : undefined) || phone;
  return {
    rung: num(t?.rung),
    answered: num(t?.answered),
    hungUpWhileRinging: num(t?.hung_up),
    avgAnswerSeconds: round(t?.avg_answer),
    perStaff: rows.map((r) => ({ phone: r.phone, label: labelOf(r.phone, r.rang), answered: num(r.answered), avgAnswerSeconds: round(r.avg_answer) })),
  };
}
