/**
 * A47 (Complete Rental System checklist p.24): staff shift reminder texts. Off (shiftReminderMinutes "0"). Settings:
 *  - shiftReminderLines: one line per worker, "Name | phone | start time" (like "Yossi | 845-555-0101 | 8:00 AM").
 *  - shiftReminderMinutes: how long before the start the text goes (0 = Off, today; 30 to 240).
 * The text goes once a day per worker, only on days they work (Staff Schedules, when that is on), never on Shabbos or
 * Yom Tov. Staff words only. Each text costs money (about $0.008). The 3-hourly job sets the next wake time, and the
 * frequent job sends when it is due.
 */
import { and, eq, gte } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { parseShiftLines } from "@/lib/shift-lines";
import { eastern, easternMidnight } from "@/lib/payments-daily";

export function shiftReminderMinutes(s: Record<string, unknown>): number {
  const n = Math.round(Number(s.shiftReminderMinutes ?? 0));
  return Number.isFinite(n) && n > 0 ? Math.min(240, Math.max(30, n)) : 0;
}

const clock = (min: number) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
export const shiftText = (start: number, words?: unknown) => {
  const own = String(words ?? "").trim();
  return own.includes("{time}") ? own.replace(/\{time\}/g, clock(start)) : `Hup Up Attractions: a reminder, your shift starts today at ${clock(start)}.`;
};

/** Who gets a reminder now: their reminder time has come and their shift has not started. Pure. */
export function dueShiftReminders(
  s: Record<string, unknown>,
  now: Date,
  opts: { alreadySent: Set<string>; worksToday: (name: string, iso: string) => boolean; rest: boolean },
): { key: string; to: string; body: string }[] {
  const before = shiftReminderMinutes(s);
  if (!before || opts.rest) return [];
  const { date, minutes } = eastern(now);
  return parseShiftLines(s.shiftReminderLines)
    .lines.filter((l) => minutes >= l.start - before && minutes < l.start)
    .filter((l) => opts.worksToday(l.name, date))
    .map((l) => ({ key: `${l.name.toLowerCase()}|${l.phone}|${date}`, // audit Dec 4: two workers with one name each get theirs
      to: l.phone, body: shiftText(l.start, s.shiftReminderWords) }))
    .filter((r) => !opts.alreadySent.has(r.key));
}

/** The next moment a reminder is due (today or tomorrow), for the wake timer; null when none. Pure. */
export function nextShiftWake(s: Record<string, unknown>, now: Date): Date | null {
  const before = shiftReminderMinutes(s);
  if (!before) return null;
  const { date, minutes } = eastern(now);
  const times = parseShiftLines(s.shiftReminderLines).lines.map((l) => l.start - before);
  if (!times.length) return null;
  const today = times.filter((t) => t > minutes).sort((a, b) => a - b)[0];
  const mid = easternMidnight(date);
  if (today !== undefined) return new Date(mid.getTime() + Math.max(0, today) * 60_000);
  const first = Math.max(0, Math.min(...times));
  const tomorrow = easternMidnight(new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
  return new Date(tomorrow.getTime() + first * 60_000);
}

/**
 * Audit Dec 4 (Other): a reminder held back by Shabbos or Yom Tov whose shift has not started yet: the wake time for
 * when the rest ends (the rest's end from the calendar, else 15 minutes on), so it still goes before the shift. Pure.
 */
export function restWake(s: Record<string, unknown>, now: Date, opts: { alreadySent: Set<string>; worksToday: (name: string, iso: string) => boolean; rest: boolean; opensAt: Date | null }): Date | null {
  if (!opts.rest) return null;
  if (!dueShiftReminders(s, now, { ...opts, rest: false }).length) return null;
  return opts.opensAt && opts.opensAt.getTime() > now.getTime() ? opts.opensAt : new Date(now.getTime() + 15 * 60_000);
}

/** The job: sends what is due (once a day per worker) and sets the next wake time. */
export async function runShiftReminders(now = new Date()): Promise<{ sent: number }> {
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const { armWake } = await import("@/lib/wake-flags");
  if (!shiftReminderMinutes(st)) {
    await armWake("shift-reminders", null);
    return { sent: 0 };
  }
  const since = easternMidnight(eastern(now).date);
  const rows = await db
    .select({ entityId: schema.auditLog.entityId })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "staff.shift_reminder"), gte(schema.auditLog.createdAt, since)));
  const sched = await import("@/lib/staff-schedules");
  const list = sched.schedulesOn(st) ? sched.parseSchedules(st.staffSchedules) : [];
  const { restNow } = await import("@/lib/sms");
  const base = { alreadySent: new Set(rows.map((r) => r.entityId ?? "")), worksToday: (n: string, iso: string) => sched.worksOn(list, n, iso), rest: restNow(now) };
  const due = dueShiftReminders(st, now, base);
  const { sendSms } = await import("@/lib/notify");
  let sent = 0;
  for (const r of due) {
    await db.insert(schema.auditLog).values({ userId: null, action: "staff.shift_reminder", entityType: "staff", entityId: r.key, after: { to: r.to } });
    const res = await sendSms(r.to, r.body, { kind: "system", event: "staff_shift_reminder" });
    if (res.sent) sent++;
  }
  await armWake("shift-reminders", nextShiftWake(st, new Date(now.getTime() + 60_000)));
  const { bookingLock } = await import("@/lib/jewish-calendar");
  const after = base.rest ? restWake(st, now, { ...base, opensAt: bookingLock(now, st as never).opensAt ?? null }) : null;
  if (after) await armWake("shift-reminders", after, { earliest: true });
  return { sent };
}
